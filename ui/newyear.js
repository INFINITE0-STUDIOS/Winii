// New Year's Eve: the critters count down the last ten seconds together, then the screen dims and they fill it with fireworks for five seconds.
const NewYear = (() => {
  const LONG = 5000, OUT = 900, COLORS = ['#ff6b6b', '#ffd23f', '#5ad1a0', '#7aa8ff', '#b98cff', '#ff8fc0', '#ffffff'], R = (a, b) => a + Math.random() * (b - a), T = Math.PI * 2;
  const calm = matchMedia('(prefers-reduced-motion:reduce)').matches;
  let set = null, said = 0, shown = 0; // set: a pretend midnight, for testing
  const midnight = now => set ?? (d => +new Date(d.getMonth() ? d.getFullYear() + 1 : d.getFullYear(), 0, 1))(new Date(now));
  function look() {
    const now = Date.now(), at = midnight(now), left = at - now; if (!loaded || booting || !on('critters')) return; // it's the critters' show
    if (left > 0 && left <= 10000) { const n = Math.ceil(left / 1000); if (n !== said) { if (SAVER && ROLE === 'main') saverStop(); said = n; Plaza.chorus(n + '!'); } }
    else if (left <= 0 && left > -LONG && shown !== at) { shown = at; said = 0; fireworks(at); }
  }
  function fireworks(at) {
    const cv = h('canvas', { id: 'nysky' }), c = cv.getContext('2d'), d = Math.min(devicePixelRatio || 1, 2); let W = 0, H = 0, rockets = [], next = 0, last = performance.now(), turn = 0;
    const size = () => { W = innerWidth; H = innerHeight; cv.width = W * d; cv.height = H * d; c.setTransform(d, 0, 0, d, 0, 0); }; size(); addEventListener('resize', size);
    document.body.append(cv); void cv.offsetWidth; cv.classList.add('on'); Plaza.chorus('');
    // Each part of the screen gets its turn, so they end up all over it
    const spots = Array.from({ length: 12 }, (_, i) => i).sort(() => Math.random() - .5);
    function shoot() {
      const from = Plaza.shooter(), i = spots[turn++ % 12], x = (i % 4 + R(.15, .85)) / 4 * W, y = (Math.floor(i / 4) + R(.2, .8)) / 3 * H * .92;
      rockets.push({ x0: from ? from.x : R(.05, .95) * W, y0: from ? from.y : H, x, y, age: 0, up: calm ? 0 : R(.45, .7), c: COLORS[Math.floor(R(0, 7))], c2: COLORS[Math.floor(R(0, 7))], n: Math.floor(R(18, 28)), size: R(.13, .23) * Math.min(H, W * .7), turn: R(0, 1) });
    }
    // Each letter pops in after the last, then they bob in a wave
    function words(t) {
      const text = 'HAPPY NEW YEARS!', f = Math.min(W * .088, H * .17); c.font = `800 ${f}px ${getComputedStyle(document.body).fontFamily}`; c.textAlign = 'center'; c.textBaseline = 'middle'; c.lineJoin = 'round'; c.lineWidth = f * .16; c.strokeStyle = '#0b1230';
      const wide = [...text].map(x => c.measureText(x).width + f * .03); let x = W / 2 - wide.reduce((a, b) => a + b) / 2;
      for (const front of [false, true]) { let at = x; [...text].forEach((l, i) => {
        const k = calm ? 1 : Math.max(0, Math.min(1, (t - i * .04) / .35)), pop = calm ? 1 : k < 1 ? k * (1 + .5 * Math.sin(k * Math.PI)) : 1; if (pop > 0) { c.save(); c.translate(at + wide[i] / 2, H * .46 + (calm ? 0 : Math.sin(t * 3 - i * .45) * f * .06)); c.scale(pop, pop); if (front) { c.fillStyle = COLORS[i % 7]; c.fillText(l, 0, 0); } else c.strokeText(l, 0, 0); c.restore(); } at += wide[i];
      }); }
    }
    function frame(now) {
      const dt = Math.min(.05, (now - last) / 1000), gone = Date.now() - at; last = now; if (gone > LONG + OUT || gone < 0) { removeEventListener('resize', size); cv.remove(); return; }
      if (gone > LONG) cv.classList.remove('on'); else if ((next -= dt) < 0) { next = calm ? .5 : R(.07, .17); shoot(); }
      c.clearRect(0, 0, W, H); c.lineCap = 'round'; rockets = rockets.filter(r => (r.age += dt) < r.up + 1.5);
      for (const r of rockets) {
        if (r.age < r.up) { const k = r.age / r.up, at = k => { const e = 1 - (1 - k) ** 2; return [r.x0 + (r.x - r.x0) * k, r.y0 + (r.y - r.y0) * e]; }, tail = at(Math.max(0, k - .14)), tip = at(k); c.globalAlpha = 1; c.strokeStyle = c.fillStyle = r.c; c.lineWidth = H * .005; c.beginPath(); c.moveTo(...tail); c.lineTo(...tip); c.stroke(); continue; }
        const k = (r.age - r.up) / 1.5, out = 1 - (1 - k) ** 3, drop = k * k * H * .06; c.globalAlpha = Math.max(0, 1 - k) ** .7;
        for (const [len, col, thick, shift] of [[r.size, r.c, .0058, 0], [r.size * .55, r.c2, .0046, .5]]) { c.strokeStyle = col; c.lineWidth = H * thick; c.beginPath(); for (let i = 0; i < r.n; i++) { const a = r.turn + (i + shift) / r.n * T, d1 = len * out, d0 = len * Math.max(0, out - .3); c.moveTo(r.x + Math.cos(a) * d0, r.y + Math.sin(a) * d0 + drop * .6); c.lineTo(r.x + Math.cos(a) * d1, r.y + Math.sin(a) * d1 + drop); } c.stroke(); }
        c.fillStyle = '#fff'; c.beginPath(); c.arc(r.x, r.y, H * .02 * Math.max(0, 1 - k * 2.5), 0, T); c.fill();
      }
      c.globalAlpha = 1; words(gone / 1000); requestAnimationFrame(frame);
    }
    requestAnimationFrame(frame);
  }
  setInterval(look, 100);
  return { pretend(ms) { set = ms == null ? null : Date.now() + ms; said = shown = 0; } };
})();
