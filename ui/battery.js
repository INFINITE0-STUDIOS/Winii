// The battery at the top, and its page. Only on devices that have one. Uses the helpers in app.js and connections.js
let BAT = null, batPanel = null;
const batTime = m => { m = Math.max(1, Math.round(m)); const hr = Math.floor(m / 60), min = m % 60; return [hr ? `${hr} hr` : '', min || !hr ? `${min} min` : ''].filter(Boolean).join(' '); };
const batLow = b => b.percent <= 20 && !b.plugged, batFull = b => b.plugged && !b.charging && b.percent >= 99;
const batState = b => b.charging ? b.until ? `Fully charged in about ${batTime(b.until)}` : 'Charging' : batFull(b) ? 'Fully charged' : b.plugged ? 'Plugged in, not charging' : b.left ? `About ${batTime(b.left)} left` : 'On battery';
// The inside fills up with the charge, and a bolt shows while it's plugged in
const batDraw = b => svgNode('svg', { viewBox: '0 0 30 24', class: 'bat' + (batLow(b) ? ' low' : b.saving ? ' saving' : ''), 'aria-hidden': 'true' }, svgNode('rect', { x: 2, y: 6, width: 23, height: 12, rx: 3.5 }), svgNode('path', { d: 'M28 10.500v3' }), svgNode('rect', { x: 4.5, y: 8.5, width: Math.max(1.5, 18 * b.percent / 100), height: 7, rx: 1.5, class: 'level' }), ...(b.plugged ? [svgNode('path', { d: 'M15 3.500 9.500 13h4L12 20.500 17.500 11h-4z', class: 'bolt' })] : []));
function batPaint() {
  const e = $('#batt'); e.hidden = !BAT; if (!BAT) return; e.replaceChildren(batDraw(BAT), ...(on('batPercent') ? [h('b', {}, BAT.percent + '%')] : []));
  e.title = `${BAT.percent}%, ${batState(BAT)}`; e.setAttribute('aria-label', 'Battery: ' + e.title);
}
function batteryMessage(m) { const same = JSON.stringify(BAT) === JSON.stringify(m.state); BAT = m.state; if (same) return; batPaint(); if (batPanel) redraw(batPanel); }
function openBattery() {
  if (!BAT || layers.includes(batPanel)) return; const ask = setInterval(() => send('battery', { op: 'state' }), 5000); batPanel = connPanel('Battery', batBody, 'bt-save', () => { clearInterval(ask); batPanel = null; }); send('battery', { op: 'state' });
}
function batBody() {
  const b = BAT; if (!b) return [h('p', {}, 'The battery isn\'t there anymore.')];
  const meter = (label, value, unit) => h('div', { className: 'meter' }, h('span', {}, label), h('b', {}, value), h('small', {}, unit)), health = b.full && b.design ? Math.min(100, Math.round(b.full / b.design * 100)) : null, w = b.watts == null ? null : Math.abs(b.watts), wh = v => `${v.toFixed(1)} Wh`;
  return [h('div', { className: 'batnow' }, batDraw(b), h('p', { className: 'connstate' }, h('b', {}, b.percent + '%'), batState(b))),
    h('div', { className: 'meters' }, meter('Health', health == null ? '–' : health + '%', health == null ? 'Not reported' : 'of what it held when new'), meter(b.charging ? 'Charging at' : 'Using', w == null ? '–' : w.toFixed(1), w == null ? 'Not reported' : 'watts'), meter('Charge', b.now == null ? '–' : b.now.toFixed(1), b.now == null ? 'Not reported' : b.full ? `of ${wh(b.full)}` : 'Wh')),
    b.design ? h('p', { className: 'note' }, `It held ${wh(b.design)} when it was new.`) : null,
    h('h3', {}, 'Power saving'), h('div', { className: 'row' }, item('bt-save', 'Power saving mode', () => { Sound.play('ok'); send('battery', { op: 'saver', on: !b.saver }); }, '', b.saver ? 'On' : 'Off')),
    h('p', { className: 'note' }, b.saver ? b.plugged ? 'It starts when you unplug, and stays on until you turn it off here.' : 'Windows is using less power so the battery lasts longer. It stays on until you turn it off here.' : b.saving ? 'Windows is already saving power on its own right now.' : 'Uses Windows\' energy saver while you\'re unplugged. The screen may get dimmer.'),
    h('h3', {}, 'Icon'), h('div', { className: 'row' }, item('bt-pct', 'Show percentage', () => { Sound.play('ok'); const v = !on('batPercent'); S.settings.batPercent = v; setting('batPercent', v); batPaint(); redraw(batPanel); }, '', on('batPercent') ? 'On' : 'Off'))].filter(Boolean);
}
$('#batt').onclick = () => { if (booting || starting) return; setDock(false); openBattery(); };
