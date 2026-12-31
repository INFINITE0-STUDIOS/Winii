// The weather page: now, the next hours and the next week, for this PC's location or saved cities.
let WX = {}, wxTimer = 0;
const wxSaved = () => ({ places: [], at: 0, metric: !/-(US|LR|MM)$/i.test(navigator.language), ...(S.settings.weather || {}) }), wxSave = w => { S.settings.weather = w; setting('weather', w); };
const wxPlaces = () => [...(wxSaved().here ? [{ here: true, name: 'My location', region: '' }] : []), ...wxSaved().places];
const WX_WORDS = { 0: 'Clear', 1: 'Mostly clear', 2: 'Partly cloudy', 3: 'Cloudy', 45: 'Fog', 48: 'Freezing fog', 51: 'Light drizzle', 53: 'Drizzle', 55: 'Heavy drizzle', 56: 'Freezing drizzle', 57: 'Freezing drizzle', 61: 'Light rain', 63: 'Rain', 65: 'Heavy rain', 66: 'Freezing rain', 67: 'Freezing rain', 71: 'Light snow', 73: 'Snow', 75: 'Heavy snow', 77: 'Snow grains', 80: 'Light showers', 81: 'Showers', 82: 'Heavy showers', 85: 'Snow showers', 86: 'Heavy snow showers', 95: 'Thunderstorms', 96: 'Thunderstorms with hail', 99: 'Thunderstorms with hail' };
// Round, glossy pictures in the theme's colors, put together from a few shapes
function wxIcon(code, day = 1) {
  const NS = 'http://www.w3.org/2000/svg', s = document.createElementNS(NS, 'svg'), add = (tag, at) => { const e = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(at)) e.setAttribute(k, v); s.append(e); }; s.setAttribute('viewBox', '0 0 48 48'); s.setAttribute('aria-hidden', 'true'); s.setAttribute('class', 'wxi');
  const line = { stroke: '#fff', 'stroke-width': 2, 'stroke-linejoin': 'round', 'stroke-linecap': 'round' }, wet = code >= 51, clear = code <= 1, part = code === 2 || code === 80 || code === 85;
  const sun = (x, y, r) => { for (let i = 0; i < 8; i++) { const a = i * Math.PI / 4; add('line', { x1: x + Math.cos(a) * (r + 3), y1: y + Math.sin(a) * (r + 3), x2: x + Math.cos(a) * (r + 6.5), y2: y + Math.sin(a) * (r + 6.5), stroke: '#ffc531', 'stroke-width': 3, 'stroke-linecap': 'round' }); } add('circle', { cx: x, cy: y, r, fill: '#ffc531', ...line }); };
  const moon = (x, y, k) => add('path', { d: `M${x + 3 * k} ${y - 11 * k}a${11 * k} ${11 * k} 0 1 0 ${8 * k} ${15 * k}a${9 * k} ${9 * k} 0 0 1 ${-8 * k} ${-15 * k}z`, fill: '#ffe08a', ...line });
  if (clear) day ? sun(24, 24, 10) : moon(24, 25, 1.25); else if (part) day ? sun(32, 15, 7) : moon(32, 14, .75);
  if (!clear) { const y = wet ? -5 : code === 45 || code === 48 ? -6 : 2; add('path', { d: `M14 ${37 + y}a8 8 0 0 1 -.6 -16a11 11 0 0 1 21 -1.500a8.700 8.700 0 0 1 -.4 17.500z`, fill: 'url(#dockfill)', ...line }); }
  const low = xs => xs.map((x, i) => [x, 37 + (i % 2) * 2]);
  if (code === 45 || code === 48) for (const [y, a, b] of [[36, 11, 37], [41.5, 15, 33]]) add('line', { x1: a, x2: b, y1: y, y2: y, stroke: '#cfe3ee', 'stroke-width': 3, 'stroke-linecap': 'round' });
  else if (code >= 95) add('path', { d: 'M26 30l-6 8h5l-2.500 7 8-9.500h-5l3-5.500z', fill: '#ffc531', stroke: '#fff', 'stroke-width': 1.3, 'stroke-linejoin': 'round' });
  else if ((code >= 71 && code <= 77) || code >= 85) for (const [x, y] of low([16, 24, 32])) add('circle', { cx: x, cy: y + 1.5, r: 2.3, fill: '#fff', stroke: '#9cc7e8', 'stroke-width': 1 });
  else if (wet) for (const [x, y] of low([17, 25, 33])) add('line', { x1: x, y1: y - 1, x2: x - 2, y2: y + 5, stroke: '#4fb4ff', 'stroke-width': 3, 'stroke-linecap': 'round' });
  return s;
}
function openWeather() {
  setDock(false); if (booting || starting || drag || layers.some(l => l.weather)) return; WX = { data: null };
  push(weatherView, 'wx-places'); Object.assign(layers.at(-1), { weather: true, page: true, close: () => { clearInterval(wxTimer); wxTimer = 0; } }); clearInterval(wxTimer); wxTimer = setInterval(() => wxLoad(true), 900000);
  if (wxPlaces().length) wxLoad(); else wxChoose();
}
function wxLoad(quiet) { const w = wxSaved(), all = wxPlaces(), p = all[Math.min(w.at, all.length - 1)]; if (!p) { WX = {}; return drawLayer(); } const key = JSON.stringify([p.here ? 'here' : [p.lat, p.lon], w.metric]); WX = { key, data: quiet ? WX.data : null, place: p }; if (!quiet) drawLayer(); send('weather', { op: 'get', key, here: !!p.here, lat: p.lat || 0, lon: p.lon || 0, metric: w.metric }); }
function weatherMessage(m) {
  if (m.op === 'now') return skyCame(m);
  if (m.op === 'find') { const l = layers.at(-1); if (l?.wxfind && l.look === m.key) { l.found = m.list || []; l.error = m.error; $('#wxfound')?.replaceChildren(...l.rows()); } return; }
  if (m.key !== WX.key) return; if (m.data || !WX.data) { WX.data = m.data; WX.error = m.error; WX.noPlace = m.noPlace; if (m.data) skyCame(m); } if (layers.at(-1)?.weather) drawLayer();
}
const wxHour = t => { const h_ = +t.slice(11, 13); return `${h_ % 12 || 12} ${h_ < 12 ? 'AM' : 'PM'}`; }, wxDeg = n => Math.round(n) + '°';
function weatherView() {
  const w = wxSaved(), d = WX.data, p = WX.place, top = h('div', { className: 'row wxtop' }, item('wx-places', p ? 'Change place' : 'Choose a place', wxChoose, p ? '' : 'go'), item('wx-unit', w.metric ? 'Celsius' : 'Fahrenheit', () => { Sound.play('ok'); wxSave({ ...w, metric: !w.metric }); wxLoad(); }));
  const body = !p ? [h('p', { className: 'swait' }, 'Choose a place to see its weather.')] : !d ? [h('p', { className: 'swait' }, WX.error || 'Getting the weather…')] : (() => {
    const c = d.current, D = d.daily, lo = Math.min(...D.temperature_2m_min), hi = Math.max(...D.temperature_2m_max), at = t => ((t - lo) / Math.max(1, hi - lo) * 100).toFixed(1);
    return [h('div', { className: 'wxnow' }, wxIcon(c.weather_code, c.is_day), h('div', {}, h('b', {}, wxDeg(c.temperature_2m)), h('span', {}, WX_WORDS[c.weather_code] || '')), h('dl', {}, [['Feels like', wxDeg(c.apparent_temperature)], ['High and low', `${wxDeg(D.temperature_2m_max[0])} / ${wxDeg(D.temperature_2m_min[0])}`], ['Humidity', c.relative_humidity_2m + '%'], ['Wind', `${Math.round(c.wind_speed_10m)} ${w.metric ? 'km/h' : 'mph'}`], ['Sunrise', calTime(D.sunrise[0].slice(11, 16))], ['Sunset', calTime(D.sunset[0].slice(11, 16))]].map(([k, v]) => h('div', {}, h('dt', {}, k), h('dd', {}, v))))),
      h('div', { className: 'wxcols' }, h('div', { className: 'wxcard' }, h('h3', {}, 'Next 24 hours'), h('div', { className: 'wxhours' }, d.hourly.time.map((t, i) => i % 2 ? null : h('div', {}, h('small', {}, i ? wxHour(t) : 'Now'), wxIcon(d.hourly.weather_code[i], d.hourly.is_day[i]), h('b', {}, wxDeg(i ? d.hourly.temperature_2m[i] : c.temperature_2m)), h('small', { className: 'wxwet' }, d.hourly.precipitation_probability[i] >= 10 ? d.hourly.precipitation_probability[i] + '%' : ''))))),
        h('div', { className: 'wxcard' }, h('h3', {}, 'Next 7 days'), D.time.map((t, i) => h('div', { className: 'wxday' }, h('b', {}, i ? calDay(t).toLocaleDateString('en-US', { weekday: 'short' }) : 'Today'), wxIcon(D.weather_code[i]), h('small', { className: 'wxwet' }, D.precipitation_probability_max[i] >= 10 ? D.precipitation_probability_max[i] + '%' : ''), h('span', {}, wxDeg(D.temperature_2m_min[i])), h('i', { className: 'wxbar' }, h('i', { style: `left:${at(D.temperature_2m_min[i])}%;right:${100 - at(D.temperature_2m_max[i])}%` })), h('span', {}, wxDeg(D.temperature_2m_max[i])))))),
      h('p', { className: 'wxfrom' }, 'Weather from Open-Meteo')];
  })();
  return h('section', { className: 'shop apppage' }, appHead('sky', p ? [p.name, p.region].filter(Boolean).join(', ') : 'Weather', top), h('div', { className: 'scroll' }, body));
}
function wxChoose() {
  const go = i => { back(); wxSave({ ...wxSaved(), at: i }); wxLoad(); }; let wait = 0; const l = { wxfind: true, look: '', found: null };
  const add = p => { const w = wxSaved(), same = w.places.findIndex(x => x.lat === p.lat && x.lon === p.lon), places = same < 0 ? [...w.places, p] : w.places; back(); wxSave({ ...w, places, at: (w.here ? 1 : 0) + (same < 0 ? places.length - 1 : same) }); wxLoad(); };
  l.rows = () => {
    if (l.look) return !l.found ? [h('p', { className: 'note' }, l.error || 'Looking…')] : l.found.length ? l.found.map((p, i) => item('wf-' + i, p.name, () => add(p), '', p.region)) : [h('p', { className: 'note' }, l.error || 'No city by that name.')];
    const w = wxSaved(), all = wxPlaces(); return [w.here ? null : item('wx-here', 'Use this PC\'s location', () => { back(); wxSave({ ...w, here: true, at: 0 }); wxLoad(); }), ...all.map((p, i) => h('div', { className: 'wxplace' }, item('wp-' + i, p.name, () => go(i), i === w.at ? 'on' : '', p.region), h('button', { className: 'item x', tabIndex: -1, ariaLabel: `Remove ${p.name}`, data: { f: '', k: 'wr-' + i }, onclick: () => { Sound.play('back'); const at = w.at > i || w.at >= all.length - 1 ? Math.max(0, w.at - 1) : w.at; wxSave(p.here ? { ...w, here: false, at } : { ...w, places: w.places.filter(x => x !== p), at }); layers.at(-1).focus = 'wxq'; drawLayer(); wxStale(); } }, '✕')))].filter(Boolean);
  };
  push(() => h('section', { className: 'panel small sheet pickgame' }, h('div', { className: 'pgtop' }, h('h2', {}, 'Choose a place'), h('span', { className: 'item box find', data: { f: '', k: 'wxq' } }, h('input', { value: l.look, placeholder: 'Search for a city', ariaLabel: 'Search for a city', spellcheck: false, oninput: e => { l.look = e.target.value.trim(); l.found = null; l.error = null; $('#wxfound').replaceChildren(...l.rows()); clearTimeout(wait); if (l.look.length > 1) wait = setTimeout(() => send('weather', { op: 'find', key: l.look }), 350); } }))), h('div', { className: 'scroll' }, h('div', { className: 'menulist', id: 'wxfound' }, l.rows()))), 'wxq');
  Object.assign(l, layers.at(-1)); Object.assign(layers.at(-1), l); layers[layers.length - 1] = l; l.enter = () => { if (l.found?.[0]) add(l.found[0]); }; l.busy = true;
}
function wxStale() { const all = wxPlaces(), p = all[Math.min(wxSaved().at, all.length - 1)]; if (JSON.stringify(p) !== JSON.stringify(WX.place)) { WX = {}; const now = layers.at(-1); now.close = () => wxLoad(); } }
