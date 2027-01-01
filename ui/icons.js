// The icons beside the clock can be dragged into another order. Those and the taskbar's can be hidden with a right-click, and come back in Settings
const TOP_NAMES = { dl: 'Downloads', bell: 'Notifications', batt: 'Battery', net: 'Internet', gear: 'Settings' }, topIcons = () => [...document.querySelectorAll('#status>button')], afterIcons = topIcons().at(-1).nextElementSibling;
const iconKey = b => b.closest('#dock') ? 'dock-' + b.dataset.d : 'top-' + b.id, iconName = b => b.closest('#dock') ? b.getAttribute('aria-label') : TOP_NAMES[b.id], iconsOff = () => S.settings.iconsOff || [], iconAt = e => e.closest('#dock button,#status>button');
let iconDrag = null, iconDropped = -999;
function orderIcons() {
  for (const b of [...topIcons(), ...dockButtons()]) b.classList.toggle('gone', iconsOff().includes(iconKey(b)));
  const l = S.settings.icons; if (iconDrag || !Array.isArray(l)) return; const all = topIcons(), at = b => { const i = l.indexOf(b.id); return i < 0 ? 99 : i; }, now = [...all].sort((a, b) => at(a) - at(b)); if (now.some((b, i) => b !== all[i])) now.forEach(b => $('#status').insertBefore(b, afterIcons));
}
function hideIcon(key, off) { S.settings.iconsOff = off ? [...iconsOff(), key] : iconsOff().filter(k => k !== key); setting('iconsOff', S.settings.iconsOff); orderIcons(); }
function askHide(b) {
  const name = iconName(b), key = iconKey(b); if (key === 'top-gear') return toast('Settings stays, so you can always bring the others back', true); if (b.closest('#dock') && dockButtons().filter(x => !x.classList.contains('gone')).length < 2) return toast('The taskbar needs at least one icon', true);
  setDock(false); Sound.play('ok'); push(() => h('section', { className: 'panel small' }, h('div', { className: 'scroll' }, h('h2', {}, `Hide ${name}?`), h('p', {}, 'You can bring it back in Settings, under Show or hide icons.'), h('div', { className: 'row' }, item('hi-yes', 'Hide', () => { back(); hideIcon(key, true); toast(`${name} hidden`); }, 'go'), item('hi-no', 'Cancel', () => back())))), 'hi-no');
}
function openIcons() {
  const row = b => { const key = iconKey(b), off = iconsOff().includes(key); return item('ic-' + key, iconName(b), () => { if (!off && b.closest('#dock') && dockButtons().filter(x => !x.classList.contains('gone')).length < 2) return toast('The taskbar needs at least one icon', true); Sound.play('ok'); hideIcon(key, !off); drawLayer(); }, '', off ? 'Hidden' : 'Shown'); };
  push(() => h('section', { className: 'panel' }, h('div', { className: 'scroll' }, h('h2', {}, 'Show or hide icons'), h('h3', {}, 'Beside the clock'), h('div', { className: 'row' }, topIcons().filter(b => b.id !== 'gear' && (b.id !== 'batt' || BAT)).map(row)), h('p', { className: 'note' }, 'Downloads only shows while something is downloading. Drag these icons to change their order.'), h('h3', {}, 'Taskbar'), h('div', { className: 'row' }, dockButtons().map(row)))), 'ic-top-bell');
}
$('#status').addEventListener('pointerdown', e => { const b = e.target.closest('button'); if (b && e.button === 0 && !layers.length) iconDrag = { b, x: e.clientX, grab: e.clientX - b.getBoundingClientRect().left, on: false, shift: b.getBoundingClientRect().left - b.offsetLeft }; });
addEventListener('pointermove', e => {
  const d = iconDrag; if (!d) return; if (!d.on) { if (Math.abs(e.clientX - d.x) < 7) return; d.on = true; d.b.classList.add('moving'); Sound.play('ok'); }
  const all = topIcons().filter(b => b.offsetWidth), rest = all.filter(b => b !== d.b), middle = e.clientX - d.grab + d.b.offsetWidth / 2 - d.shift, to = rest.filter(b => b.offsetLeft + b.offsetWidth / 2 < middle).length;
  if (to !== all.indexOf(d.b)) { const was = new Map(rest.map(b => [b, b.offsetLeft])); $('#status').insertBefore(d.b, rest[to] || afterIcons); Sound.play('move', to); rest.forEach(b => { const dx = was.get(b) - b.offsetLeft; if (dx) b.animate([{ translate: `${dx}px 0` }, { translate: '0 0' }], { duration: 180, easing: 'ease-out', composite: 'add' }); }); }
  const base = d.b.offsetParent.getBoundingClientRect().left; d.b.style.translate = `${e.clientX - d.grab - base - d.b.offsetLeft}px 0`;
});
function dropIcon() { const d = iconDrag; iconDrag = null; if (!d?.on) return; d.b.classList.remove('moving'); d.b.style.translate = ''; iconDropped = performance.now(); S.settings.icons = topIcons().map(b => b.id); setting('icons', S.settings.icons); Sound.play('ok'); }
addEventListener('pointerup', dropIcon); addEventListener('pointercancel', dropIcon); addEventListener('blur', dropIcon);
$('#status').addEventListener('click', e => { if (performance.now() - iconDropped < 200) { e.stopPropagation(); e.preventDefault(); } }, true); // letting go after a drag isn't a click
