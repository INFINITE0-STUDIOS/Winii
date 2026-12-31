// Touch screens. A tap is a click; everything else is here:
// swipe sideways to change pages, slide along the groups, swipe down from the top for the taskbar,
// and press and hold to pick something up, or to open its options if it isn't moved.
let touch = null; const HOLD = 420, MENUS = '.song,.card,.who,.photo', LIFTS = '#lists .card,#songs .song', asMouse = (kind, el, t, more = {}) => el.dispatchEvent(new MouseEvent(kind, { bubbles: true, cancelable: true, view: window, clientX: t.clientX, clientY: t.clientY, button: 0, buttons: 1, movementX: 1, movementY: 1, ...more }));
addEventListener('pointerdown', e => { if (e.pointerType !== 'touch') return; touchAt = performance.now(); document.body.classList.remove('mouse'); document.body.classList.add('touch'); if (device !== 'touch') useDevice('touch'); }, true);
addEventListener('pointermove', e => { if (e.pointerType === 'mouse' && performance.now() - touchAt > 900 && document.body.classList.contains('touch')) document.body.classList.remove('touch'); }, true);
addEventListener('touchstart', e => {
  clearTimeout(touch?.timer); if (e.touches.length > 1) return endTouch(true); const t = e.touches[0], el = e.target; touchAt = performance.now();
  if ($('#dock').classList.contains('show') && !el.closest('#dock')) setDock(false); // tapping anywhere else puts the taskbar away
  touch = { x: t.clientX, y: t.clientY, lx: t.clientX, el, t, mode: el.closest('#dock,#player,.pseek,.bgseek,.grip,input,.vbar') && !el.closest('#player') ? 'own' : '', top: t.clientY < 28 && !layers.length };
  const own = el.closest('#sea') ? 'own' : ''; if (own && !touch.top) touch.mode = view === 'plaza' && !Plaza.touch(t.clientX, t.clientY) ? '' : 'own'; if (touch.mode !== 'own' && !touch.top) touch.timer = setTimeout(held_, HOLD);
}, { passive: true });
function held_() {
  const d = touch; if (!d || d.mode) return; const tile = d.el.closest('.tile,.tab');
  if (tile && !d.el.closest('.wx,[data-p]') && !drag && !starting && root().contains(tile) && canMove(tile.dataset.k)) { d.mode = 'tile'; startDrag({ id: tile.dataset.k, x: d.x, y: d.y, mouse: true }); }
  else if (d.el.closest('#player') && !layers.length) { d.mode = 'done'; touchDone = performance.now(); playerMenu(); }
  else if (d.el.closest(MENUS)) { d.mode = d.el.closest(LIFTS) ? 'lift' : 'menu'; Sound.play('move', 6); d.el.closest(MENUS).classList.add('pressed'); }
}
addEventListener('touchmove', e => {
  const d = touch; if (!d) return; const t = e.touches[0], dx = t.clientX - d.x, dy = t.clientY - d.y, far = Math.hypot(dx, dy); d.t = t; if (d.mode === 'own') return;
  if (['tile', 'lift', 'carry', 'menu', 'tabs', 'done'].includes(d.mode)) e.preventDefault(); // it's held, so the page underneath stays put
  if (d.mode === 'tile') return void (drag && dragMouse(t.clientX, t.clientY));
  if (d.mode === 'lift' && far > 8) { d.mode = 'carry'; unpress(); asMouse('mousedown', d.el, { clientX: d.x, clientY: d.y }); }
  if (d.mode === 'carry') return void asMouse('mousemove', window, t);
  if (d.mode === 'tabs') { $('#tabs').scrollLeft -= t.clientX - d.lx; d.lx = t.clientX; return; }
  if (d.mode || far < 10) return; clearTimeout(d.timer);
  if (d.top && dy > 34 && dy > Math.abs(dx)) { d.mode = 'done'; touchDone = performance.now(); return setDock(true); }
  if (d.top && far < 60) return; // could still become a swipe down
  if (d.el.closest('#tabs') && Math.abs(dx) > Math.abs(dy)) { d.mode = 'tabs'; d.lx = t.clientX; }
  else if (!layers.length && Math.abs(dx) > Math.abs(dy) * 1.4 && d.el.closest('#deck')) d.mode = 'swipe'; else if (d.el.closest('.wordpage')) { handsOff = performance.now() + 5000; d.mode = 'scroll'; } else if (far > 24) d.mode = 'scroll';
}, { passive: false });
const unpress = () => document.querySelectorAll('.pressed').forEach(e => e.classList.remove('pressed'));
function endTouch(cancel) {
  const d = touch; touch = null; if (!d) return; clearTimeout(d.timer); touchAt = performance.now(); unpress(); const dx = d.t.clientX - d.x; if (d.mode && d.mode !== 'own') touchDone = performance.now();
  if (d.mode === 'tile') { const id = drag?.id, still = Math.hypot(dx, d.t.clientY - d.y) < 9; drop(cancel || still); if (still && !cancel && isWidget(id)) widgetMenu(id); else if (still && !cancel && id?.startsWith('tab:')) tabMenu(id.slice(4)); return; } if (d.mode === 'carry') return cancel ? stopCarry(true) : void asMouse('mouseup', window, d.t);
  if ((d.mode === 'menu' || d.mode === 'lift') && !cancel) return layers.at(-1)?.context?.({ target: d.el });
  if (d.mode === 'swipe' && !cancel && Math.abs(dx) > 55) goPage(dx < 0 ? 1 : -1);
}
addEventListener('touchend', () => endTouch(false)); addEventListener('touchcancel', () => endTouch(true));
// The click that follows a swipe, hold or drag isn't a tap
let touchDone = -999; addEventListener('click', e => { if (performance.now() - touchDone < 350 && document.body.classList.contains('touch') && e.isTrusted) { e.stopPropagation(); e.preventDefault(); } }, true);
