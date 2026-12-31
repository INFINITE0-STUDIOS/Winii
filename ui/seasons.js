// The time of year in the plaza: hats, decorations and what drifts through the air. Plaza draws all of it.
const Seasons = (() => {
  let at = null; const T = Math.PI * 2, day = d => Math.floor((Date.UTC(d.getFullYear(), d.getMonth(), d.getDate())) / 864e5);
  function easter(y) { const a = y % 19, b = Math.floor(y / 100), c = y % 100, d = Math.floor(b / 4), e = b % 4, g = Math.floor((8 * b + 13) / 25), i = (19 * a + b - d - g + 15) % 30, k = (2 * e + 2 * Math.floor(c / 4) - i - c % 4 + 32) % 7, m = Math.floor((a + 11 * i + 22 * k) / 451), n = i + k - 7 * m + 114; return new Date(y, Math.floor(n / 31) - 1, n % 31 + 1); }
  // The user's birthday from Settings, like 7-4. Someone born on February 29 gets the 28th in other years
  let born = '';
  function isBirthday(d) { const [m, n] = born.split('-').map(Number); return !!n && d.getMonth() + 1 === m && d.getDate() === Math.min(n, new Date(d.getFullYear(), m, 0).getDate()); }
  let us = true; // the Fourth of July and Thanksgiving are only for people in the US
  // Both Eids move about eleven days earlier each year, so they're looked up in the Islamic calendar. Where the moon is watched for, it can be a day off
  const hijri = new Intl.DateTimeFormat('en-u-ca-islamic-umalqura-nu-latn', { month: 'numeric', day: 'numeric' });
  function eid(d) { const p = Object.fromEntries(hijri.formatToParts(d).map(x => [x.type, +x.value])); return p.month === 10 && p.day <= 3 ? 'eidfitr' : p.month === 12 && p.day >= 10 && p.day <= 13 ? 'eidadha' : ''; }
  // What all the critters say at launch, only on the day itself even though the decorations are up longer
  function wish(d) {
    if (isBirthday(d)) return 'Happy birthday!'; if (eid(d)) return 'Eid Mubarak!'; const md = (d.getMonth() + 1) * 100 + d.getDate(); if (us && md === 704) return 'Happy Fourth of July!';
    const same = { 1231: 'Happy New Year!', 101: 'Happy New Year!', 214: "Happy Valentine's Day!", 317: "Happy St. Patrick's Day!", 1031: 'Happy Halloween!', 1224: 'Merry Christmas!', 1225: 'Merry Christmas!' }[md]; if (same) return same;
    const y = d.getFullYear(); if (day(d) === day(easter(y))) return 'Happy Easter!'; return us && d.getMonth() === 10 && d.getDay() === 4 && Math.ceil(d.getDate() / 7) === 4 ? 'Happy Thanksgiving!' : '';
  }
  function find(d) {
    if (isBirthday(d)) return 'birthday'; const moon = eid(d); if (moon) return moon; const m = d.getMonth() + 1, n = d.getDate(), y = d.getFullYear(), md = m * 100 + n, t = day(d), east = day(easter(y)), thanks = day(new Date(y, 10, 1 + (11 - new Date(y, 10, 1).getDay()) % 7 + 21));
    if (md >= 1229 || md <= 102) return 'newyear'; if (md >= 1201) return 'christmas'; if (md >= 208 && md <= 214) return 'valentine'; if (md >= 311 && md <= 317) return 'stpatrick'; if (t >= east - 7 && t <= east) return 'easter';
    if (us && md >= 701 && md <= 705) return 'july4'; if (md >= 1015 && md <= 1031) return 'halloween'; if (us && t >= thanks - 7 && t <= thanks + 1) return 'thanksgiving';
    return m === 12 || m < 3 ? 'winter' : m < 6 ? 'spring' : m < 9 ? 'summer' : 'fall';
  }
  // What each one brings: a hat, something in the air, something floating on the water, and something above
  const ALL = {
    birthday: { hat: 'party', air: 'confetti', float: ['cake', 'balloons', 'present', 'balloons'], top: 'bunting' },
    eidfitr: { hat: 'kufi', float: ['lantern', 'cookies'], sky: 'crescent', top: 'lanterns' }, eidadha: { hat: 'kufi', float: ['sheep', 'lantern'], sky: 'crescent', top: 'lanterns' },
    newyear: { hat: 'party', air: 'confetti', sky: 'fireworks' }, christmas: { hat: 'santa', float: ['present', 'tree'], top: 'lights' }, valentine: { hat: 'hearts', air: 'heart' }, stpatrick: { hat: 'green', air: 'shamrock' }, easter: { hat: 'ears', air: 'petal', float: ['egg'] },
    july4: { hat: 'stars', sky: 'fireworks', top: 'flags' }, halloween: { hat: 'witch', float: ['pumpkin'], sky: 'bats' }, thanksgiving: { hat: 'pilgrim', air: 'leaf', float: ['pumpkin'] },
    winter: { hat: 'knit' }, spring: { air: 'petal' }, summer: { hat: 'sun' }, fall: { air: 'leaf' } };
  let name = '', now = {}, looked = 0;
  function get() { const t = Date.now(); if (t - looked > 60000) { looked = t; name = find(at || new Date()); now = ALL[name]; } return now; }
  const R = (a, b) => a + Math.random() * (b - a), COLORS = { confetti: ['#ff6b6b', '#ffd23f', '#5ad1a0', '#7aa8ff', '#b98cff'], petal: ['#ffc1dc', '#ffd9ea', '#ff9fc8'], leaf: ['#e2732b', '#c9432e', '#e9a52f', '#a8632c'], heart: ['#ff5d8f', '#ff8fb3', '#e8345f'], shamrock: ['#37b24d', '#2b9348', '#69db7c'] };
  const drift = Array.from({ length: 26 }, () => ({ x: Math.random(), y: Math.random(), k: Math.random(), c: Math.floor(Math.random() * 60) })), floats = [[-.86, .12], [.83, .16], [-.62, .05], [.55, .04], [-.95, .5], [.95, .56], [.12, .03]], bats = Array.from({ length: 6 }, (_, i) => ({ x: Math.random(), y: R(.12, .75), k: Math.random(), way: i % 2 ? 1 : -1 }));
  let rockets = [], next = 1;
  function step(dt, t, calm) {
    const s = get(); if (calm) return;
    if (s.air) for (const p of drift) { p.y += dt * (.035 + p.k * .04); p.x += dt * (.012 + Math.sin(t * .9 + p.k * 20) * .022); if (p.y > 1.04) { p.y = -.05; p.x = Math.random() * 1.1 - .1; } if (p.x > 1.05) p.x = -.05; }
    if (s.sky === 'bats') for (const b of bats) { b.x += b.way * dt * (.03 + b.k * .035); if (b.x > 1.08) b.x = -.08; if (b.x < -.08) b.x = 1.08; }
    if (s.sky === 'fireworks') { next -= dt; if (next < 0) { next = R(1.1, 3.4); rockets.push({ x: R(.08, .92), y: R(.12, .55), at: t, c: COLORS.confetti[Math.floor(R(0, 5))], n: Math.floor(R(12, 19)), size: R(.7, 1.25), turn: R(0, 1) }); } } rockets = rockets.filter(r => t - r.at < 2.3);
  }
  // Where a moon hangs, clear of the game's name and the clock, with a glow around it
  function shine(c, W, hz, r, much) { c.translate(W * .8, hz * .62); const glow = c.createRadialGradient(0, 0, r * .5, 0, 0, r * 2.4); glow.addColorStop(0, `rgba(255,223,138,${.33 * much})`); glow.addColorStop(1, 'rgba(255,223,138,0)'); c.fillStyle = glow; c.beginPath(); c.arc(0, 0, r * 2.4, 0, T); c.fill(); c.rotate(-.35); }
  // How far along the moon is right now: 0 is new, .25 half lit and growing, .5 full, .75 half lit and shrinking
  function phase(ms) {
    const t = (ms / 864e5 + 2440587.5 - 2451545) / 36525, s = x => Math.sin(x * Math.PI / 180), D = 297.8501921 + 445267.1114034 * t, M = 357.5291092 + 35999.0502909 * t, m = 134.9633964 + 477198.8675055 * t;
    return (((D + 6.289 * s(m) - 2.1 * s(M) + 1.274 * s(2 * D - m) + .658 * s(2 * D) + .214 * s(2 * m) + .11 * s(D)) / 360) % 1 + 1) % 1;
  }
  let ph = 0, phAt = -1e9;
  // The real moon at night, except on Eid, which has its own. up fades it in and out. South of the equator it's seen the other way up
  function night(c, W, H, hz, up, south) {
    if (up < .01 || get().sky === 'crescent') return; const now = at ? +at : Date.now(); if (Math.abs(now - phAt) > 60000) { phAt = now; ph = phase(now); }
    const r = Math.min(hz * .24, H * .062), lit = (1 - Math.cos(ph * T)) / 2, grow = ph < .5, k = Math.cos(ph * T); c.save(); c.globalAlpha = up; shine(c, W, hz, r, lit); if (grow === !!south) c.scale(-1, 1);
    c.fillStyle = '#ffffff1f'; c.beginPath(); c.arc(0, 0, r, 0, T); c.fill(); // the part in shadow
    c.fillStyle = '#ffdf8a'; c.beginPath(); c.arc(0, 0, r, -Math.PI / 2, Math.PI / 2); c.ellipse(0, 0, Math.abs(k) * r, r, 0, Math.PI / 2, -Math.PI / 2, k > 0); c.closePath(); c.fill();
    c.clip(); c.fillStyle = '#e8bf6266'; for (const [x, y, d] of [[-.35, -.3, .2], [.2, -.45, .13], [.38, .1, .22], [-.1, .35, .16], [-.55, .2, .1], [.12, -.02, .09]]) { c.beginPath(); c.arc(x * r, y * r, d * r, 0, T); c.fill(); } c.restore();
  }
  // Behind everything: fireworks and bats in the sky
  function behind(c, W, H, hz, t) {
    const s = get(); c.save();
    if (s.sky === 'fireworks') for (const r of rockets) {
      const u = t - r.at, x = r.x * W, y = r.y * hz; c.lineCap = 'round'; c.strokeStyle = c.fillStyle = r.c;
      if (u < .7) { const k = u / .7, y1 = hz + (y - hz) * (1 - (1 - k) ** 2); c.globalAlpha = .9; c.lineWidth = H * .004; c.beginPath(); c.moveTo(x, y1); c.lineTo(x, Math.min(hz, y1 + H * .03)); c.stroke(); continue; }
      const k = (u - .7) / 1.6, out = 1 - (1 - k) ** 3, len = H * .085 * r.size; c.globalAlpha = Math.max(0, 1 - k) ** .8; c.lineWidth = H * .0042;
      for (let i = 0; i < r.n; i++) { const a = r.turn + i / r.n * T, d = len * out, d0 = len * Math.max(0, out - .28), drop = k * k * H * .03; c.beginPath(); c.moveTo(x + Math.cos(a) * d0, y + Math.sin(a) * d0 + drop * .6); c.lineTo(x + Math.cos(a) * d, y + Math.sin(a) * d + drop); c.stroke(); } c.beginPath(); c.arc(x, y, H * .012 * (1 - k), 0, T); c.fill();
    }
    if (s.sky === 'crescent') {
      c.fillStyle = '#ffe3a0'; for (let i = 0; i < 26; i++) { const p = drift[i]; c.globalAlpha = .35 + .4 * Math.sin(t * (1 + p.k) + p.c); if (c.globalAlpha > 0) star(c, (i + .5 + p.k * .4) / 26 * W, (.12 + (p.c % 11) / 11 * .7) * hz, H * (.003 + p.k * .003), '#ffe3a0'); }
      const r = Math.min(hz * .24, H * .062); c.globalAlpha = 1; shine(c, W, hz, r, 1); moon(c, r, '#ffdf8a'); star(c, r * .62, 0, r * .3, '#ffdf8a');
    }
    if (s.sky === 'bats') { c.fillStyle = '#2a1840'; c.strokeStyle = '#e9dcff88'; c.lineWidth = Math.max(1, H * .0016); c.globalAlpha = .9; for (const b of bats) { const x = b.x * W, y = b.y * hz + Math.sin(t * 1.4 + b.k * 9) * H * .012, r = H * (.012 + b.k * .009), f = Math.sin(t * 9 + b.k * 9) * .7; c.beginPath(); c.moveTo(x, y + r * .5); for (const w of [-1, 1]) { c.moveTo(x, y - r * .25); c.quadraticCurveTo(x + w * r, y - r * (.8 + f), x + w * r * 2.3, y - r * f); c.quadraticCurveTo(x + w * r * 1.6, y + r * (.1 - f * .5), x + w * r * 1.2, y + r * .35); c.quadraticCurveTo(x + w * r * .7, y + r * .1, x, y + r * .7); } c.stroke(); c.fill(); c.beginPath(); c.arc(x, y, r * .5, 0, T); c.fill(); } }
    c.restore();
  }
  function moon(c, r, f) { c.fillStyle = f; c.beginPath(); c.arc(0, 0, r, .878, T - .878); c.arc(r * .42, 0, r * .8, T - 1.294, 1.294, true); c.closePath(); c.fill(); }
  const LAMPS = ['#ffcf5a', '#3fb8a5', '#8d7be0', '#e8739a'];
  const DRAW = {
    lantern(c, i) {
      const f = LAMPS[i % 4]; c.strokeStyle = '#7a5a1e'; c.beginPath(); c.arc(0, -1.12, .07, 0, T); c.stroke(); c.fillStyle = '#d9a441'; c.beginPath(); c.moveTo(-.25, -.76); c.quadraticCurveTo(-.2, -.98, 0, -1.06); c.quadraticCurveTo(.2, -.98, .25, -.76); c.closePath(); c.fill(); c.stroke();
      c.fillStyle = f; c.beginPath(); c.moveTo(-.22, -.76); c.lineTo(-.31, -.45); c.lineTo(-.2, -.14); c.lineTo(.2, -.14); c.lineTo(.31, -.45); c.lineTo(.22, -.76); c.closePath(); c.fill(); c.stroke(); c.fillStyle = '#fff6cf'; c.beginPath(); c.ellipse(0, -.43, .11, .2, 0, 0, T); c.fill(); c.beginPath(); for (const x of [-.1, .1]) { c.moveTo(x, -.76); c.lineTo(x * 1.7, -.45); c.lineTo(x, -.14); } c.stroke(); c.fillStyle = '#d9a441'; c.beginPath(); c.roundRect(-.27, -.15, .54, .15, .04); c.fill(); c.stroke();
    },
    cookies(c) { c.fillStyle = '#e8f1f5'; c.beginPath(); c.ellipse(0, -.1, .52, .12, 0, 0, T); c.fill(); c.stroke(); for (const [x, y] of [[-.27, -.2], [0, -.18], [.27, -.2], [-.14, -.38], [.14, -.38], [0, -.55]]) { c.fillStyle = '#e8bf7e'; c.beginPath(); c.ellipse(x, y, .16, .12, 0, 0, T); c.fill(); c.stroke(); c.fillStyle = '#fffaf0'; c.beginPath(); c.ellipse(x, y - .04, .09, .05, 0, 0, T); c.fill(); } },
    sheep(c) { c.fillStyle = '#4a4048'; for (const x of [-.24, -.1, .12, .26]) c.fillRect(x - .035, -.2, .07, .2); c.fillStyle = '#fffaf2'; for (const pass of [0, 1]) for (const [x, y, r] of [[-.3, -.4, .17], [-.15, -.56, .18], [.08, -.58, .18], [.26, -.44, .17], [.12, -.28, .17], [-.14, -.27, .17], [0, -.42, .24]]) { c.beginPath(); c.arc(x, y, r, 0, T); pass ? c.fill() : c.stroke(); } c.fillStyle = '#4a4048'; c.beginPath(); c.ellipse(.44, -.56, .13, .17, -.25, 0, T); c.fill(); for (const [x, a] of [[.32, .5], [.55, -.6]]) { c.beginPath(); c.ellipse(x, -.66, .1, .045, a, 0, T); c.fill(); } c.fillStyle = '#fffaf2'; c.beginPath(); c.arc(.42, -.72, .085, 0, T); c.fill(); c.fillStyle = '#fff'; for (const x of [.4, .5]) { c.beginPath(); c.arc(x, -.57, .028, 0, T); c.fill(); } },
    pumpkin(c) { c.fillStyle = '#4c8a3a'; c.fillRect(-.06, -.86, .12, .2); for (const [x, w] of [[-.27, .24], [.27, .24], [0, .27]]) { c.fillStyle = x ? '#e8741e' : '#f58a2c'; c.beginPath(); c.ellipse(x, -.38, w, .35, 0, 0, T); c.fill(); c.stroke(); } if (name === 'halloween') { c.fillStyle = '#ffe27a'; for (const x of [-.17, .17]) { c.beginPath(); c.moveTo(x - .09, -.4); c.lineTo(x + .09, -.4); c.lineTo(x, -.55); c.fill(); } c.beginPath(); c.moveTo(-.26, -.28); c.quadraticCurveTo(0, -.02, .26, -.28); c.lineTo(.12, -.24); c.lineTo(.06, -.3); c.lineTo(-.02, -.23); c.lineTo(-.1, -.29); c.fill(); } },
    present(c, i) { const [a, b] = [['#e8455a', '#ffe27a'], ['#2f9e6b', '#ffffff'], ['#3b82e0', '#ffd0e4']][i % 3]; c.fillStyle = a; c.beginPath(); c.roundRect(-.38, -.62, .76, .64, .06); c.fill(); c.stroke(); c.fillStyle = b; c.fillRect(-.08, -.62, .16, .64); c.fillRect(-.38, -.4, .76, .13); for (const w of [-1, 1]) { c.beginPath(); c.ellipse(w * .14, -.7, .15, .08, w * -.5, 0, T); c.fill(); c.stroke(); } },
    tree(c) { c.fillStyle = '#7a4a2a'; c.fillRect(-.09, -.2, .18, .22); for (const [y, w, t] of [[-.12, .55, .55], [-.45, .44, .5], [-.78, .32, .46]]) { c.fillStyle = '#25855a'; c.beginPath(); c.moveTo(-w, y); c.lineTo(0, y - t); c.lineTo(w, y); c.closePath(); c.fill(); c.stroke(); } [[-.25, -.2, '#ffd23f'], [.2, -.28, '#ff6b6b'], [-.05, -.42, '#7aa8ff'], [.12, -.62, '#ffd23f'], [-.12, -.72, '#ff8fc0'], [.03, -.95, '#ffffff']].forEach(([x, y, f]) => { c.fillStyle = f; c.beginPath(); c.arc(x, y, .055, 0, T); c.fill(); }); star(c, 0, -1.26, .15, '#ffd23f'); },
    cake(c) {
      for (const [y, w, t, f] of [[0, .46, .36, '#ff8fc0'], [-.36, .32, .3, '#fff1dc']]) { c.fillStyle = f; c.beginPath(); c.roundRect(-w, y - t, w * 2, t, .05); c.fill(); c.stroke(); c.fillStyle = y ? '#ff8fc0' : '#fff'; c.beginPath(); c.moveTo(-w, y - t + .04); for (let i = 0; i < 6; i++) { const x = -w + i * w / 3; c.quadraticCurveTo(x + w / 6, y - t + (i % 2 ? .13 : .2), x + w / 3, y - t + .06); } c.lineTo(w, y - t); c.lineTo(-w, y - t); c.fill(); }
      [-.18, 0, .18].forEach((x, i) => { c.fillStyle = ['#7aa8ff', '#ffd23f', '#5ad1a0'][i]; c.fillRect(x - .025, -.86, .05, .2); c.fillStyle = '#ff9d2e'; c.beginPath(); c.ellipse(x, -.93, .04, .075, 0, 0, T); c.fill(); c.fillStyle = '#ffe98a'; c.beginPath(); c.ellipse(x, -.91, .02, .04, 0, 0, T); c.fill(); });
    },
    balloons(c, i) { [[-.28, -1.15], [.28, -1.2], [0, -1.5]].forEach(([x, y], k) => { c.beginPath(); c.moveTo(0, 0); c.quadraticCurveTo(x * .4, y * .4, x, y + .3); c.save(); c.strokeStyle = '#ffffffaa'; c.stroke(); c.restore(); c.fillStyle = COLORS.confetti[(i + k * 2) % 5]; c.beginPath(); c.moveTo(x - .05, y + .33); c.lineTo(x, y + .25); c.lineTo(x + .05, y + .33); c.fill(); c.beginPath(); c.ellipse(x, y, .23, .28, 0, 0, T); c.fill(); c.stroke(); c.fillStyle = '#ffffff88'; c.beginPath(); c.ellipse(x - .08, y - .1, .045, .08, .4, 0, T); c.fill(); }); c.fillStyle = '#ffffffcc'; c.beginPath(); c.arc(0, -.02, .06, 0, T); c.fill(); },
    egg(c, i) { const [a, b] = [['#ffb3d1', '#fff'], ['#a7d8ff', '#ffe27a'], ['#c9f2b8', '#ff8fc0'], ['#ffe08a', '#7aa8ff']][i % 4]; c.save(); c.beginPath(); c.moveTo(0, -.85); c.bezierCurveTo(.3, -.85, .42, -.1, 0, 0); c.bezierCurveTo(-.42, -.1, -.3, -.85, 0, -.85); c.fillStyle = a; c.fill(); c.stroke(); c.clip(); c.strokeStyle = b; c.lineWidth = .08; for (const y of [-.58, -.28]) { c.beginPath(); for (let x = -.4; x <= .4; x += .1) c.lineTo(x, y + (Math.round((x + .4) * 10) % 2 ? .07 : -.03)); c.stroke(); } c.restore(); } };
  function star(c, x, y, r, f) { c.fillStyle = f; c.beginPath(); for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + i * Math.PI / 5, d = i % 2 ? r * .45 : r; c.lineTo(x + Math.cos(a) * d, y + Math.sin(a) * d); } c.closePath(); c.fill(); }
  // Things bobbing on the water, sorted in with the critters by how far back they are
  function afloat(c, project, t, ice) {
    const s = get(); if (!s.float) return [];
    return floats.map(([x, z], i) => [z, () => { const q = project(x, z), r = q.s * 1.05, still = ice > .5; c.fillStyle = '#04304033'; c.beginPath(); c.ellipse(q.x, q.y, r * .5, r * .13, 0, 0, T); c.fill(); c.save(); c.translate(q.x, q.y + (still ? 0 : Math.sin(t * 1.3 + i * 2) * r * .05)); c.rotate(still ? 0 : Math.sin(t * .9 + i) * .06); c.scale(r, r); c.strokeStyle = '#0a3a4a55'; c.lineWidth = .035; c.lineJoin = 'round'; DRAW[s.float[i % s.float.length]](c, i); c.restore(); }]);
  }
  // In front of everything: petals, leaves and the string along the top
  function front(c, W, H, sh, t) {
    const s = get(); c.save();
    if (s.air) for (const p of drift) {
      const l = COLORS[s.air], r = H * (.006 + p.k * .005); c.save(); c.translate(p.x * W, p.y * sh); c.rotate(t * (.5 + p.k) + p.c); c.scale(1, .55 + .45 * Math.abs(Math.sin(t * 1.3 + p.c))); c.fillStyle = l[p.c % l.length]; c.globalAlpha = .9; c.beginPath();
      if (s.air === 'confetti') c.rect(-r * .7, -r * .4, r * 1.4, r * .8); else if (s.air === 'petal') c.ellipse(0, 0, r, r * .6, 0, 0, T); else if (s.air === 'heart') { c.moveTo(0, r); c.bezierCurveTo(-r * 2, -r * .4, -r * .9, -r * 1.7, 0, -r * .6); c.bezierCurveTo(r * .9, -r * 1.7, r * 2, -r * .4, 0, r); }
      else if (s.air === 'shamrock') { for (let i = 0; i < 3; i++) { const a = -Math.PI / 2 + i * T / 3; c.moveTo(Math.cos(a) * r * .7 + r * .62, Math.sin(a) * r * .7); c.arc(Math.cos(a) * r * .7, Math.sin(a) * r * .7, r * .62, 0, T); } c.rect(-r * .1, 0, r * .2, r * 1.6); }
      else { c.moveTo(0, -r * 1.5); c.quadraticCurveTo(r * 1.2, -r * .3, 0, r * 1.2); c.quadraticCurveTo(-r * 1.2, -r * .3, 0, -r * 1.5); c.rect(-r * .07, r, r * .14, r * .7); } c.fill(); c.restore();
    }
    if (s.top) {
      const n = Math.max(5, Math.round(W / H * 5)), w = W / n, dip = H * .022, y0 = -H * .004, at = (i, u) => [(i + u) * w, y0 + Math.sin(u * Math.PI) * dip]; c.strokeStyle = s.top === 'lights' ? '#1d5c40' : s.top === 'lanterns' ? '#d9a441' : '#ffffffcc'; c.lineWidth = Math.max(1.5, H * .0026); c.beginPath(); for (let i = 0; i < n; i++) for (let u = 0; u <= 1; u += .1) c.lineTo(...at(i, u)); c.stroke();
      for (let i = 0; i < n; i++) for (let k = 0; k < 5; k++) { const [x, y] = at(i, (k + .5) / 5), j = i * 5 + k; if (s.top === 'lights') { const on = .55 + .45 * Math.sin(t * 2 + j * 1.9), f = ['#ff5d5d', '#ffd23f', '#5ad1a0', '#7aa8ff', '#ff8fc0'][j % 5], r = H * .0075; c.globalAlpha = on * .45; c.fillStyle = f; c.beginPath(); c.arc(x, y + r * 1.3, r * 2, 0, T); c.fill(); c.globalAlpha = 1; c.beginPath(); c.ellipse(x, y + r * 1.3, r * .75, r * 1.15, 0, 0, T); c.fill(); } else if (s.top === 'lanterns') { const r = H * .023; c.save(); if (j % 2) { c.translate(x, y + r * .55); c.rotate(-.35); j % 4 === 1 ? moon(c, r * .32, '#ffdf8a') : star(c, 0, 0, r * .32, '#ffdf8a'); } else { c.translate(x, y); c.rotate(Math.sin(t * 1.1 + j) * .06); c.translate(0, r * 1.2); c.scale(r, r); c.lineWidth = .05; DRAW.lantern(c, j / 2); } c.restore(); } else { const r = H * .017; c.fillStyle = s.top === 'bunting' ? COLORS.confetti[j % 5] : ['#e0384a', '#ffffff', '#2f62c9'][j % 3]; c.beginPath(); c.moveTo(x - r * .8, y); c.lineTo(x + r * .8, y); c.lineTo(x, y + r * 1.7); c.fill(); if (s.top === 'flags' && j % 3 === 2) star(c, x, y + r * .6, r * .38, '#fff'); } }
    }
    c.restore();
  }
  // Hats, drawn from the middle of the brim. w is half the head's width there
  const HAT = {
    kufi(c, w, h, i) { c.fillStyle = '#fffaf0'; c.beginPath(); c.moveTo(-w * .98, .05); c.lineTo(-w * .86, -h * .55); c.quadraticCurveTo(0, -h * .95, w * .86, -h * .55); c.lineTo(w * .98, .05); c.quadraticCurveTo(0, .13, -w * .98, .05); c.fill(); c.stroke(); c.strokeStyle = ['#d9a441', '#3fb8a5', '#8d7be0', '#5b8fd9'][i % 4]; c.lineWidth = .045; c.beginPath(); for (let k = 0; k <= 8; k++) c.lineTo(-w * .9 + k * w * .225, (k % 2 ? -h * .42 : -h * .12) + .02); c.stroke(); },
    santa(c, w, h) { c.fillStyle = '#e23b4c'; c.beginPath(); c.moveTo(-w, 0); c.bezierCurveTo(-w * .9, -h * 1.2, -w * .1, -h * 1.75, w * 1.05, -h * .95); c.bezierCurveTo(w * .6, -h * .9, w * .85, -h * .5, w, 0); c.closePath(); c.fill(); c.stroke(); c.fillStyle = '#fff'; c.beginPath(); c.arc(w * 1.08, -h * .88, .09, 0, T); c.fill(); c.stroke(); c.beginPath(); c.roundRect(-w - .05, -.07, w * 2 + .1, .15, .07); c.fill(); c.stroke(); },
    party(c, w, h, i) { const l = COLORS.confetti, f = l[i % 5]; c.fillStyle = f; c.beginPath(); c.moveTo(-w * .75, .02); c.lineTo(0, -h * 1.7); c.lineTo(w * .75, .02); c.quadraticCurveTo(0, .1, -w * .75, .02); c.fill(); c.stroke(); c.fillStyle = '#fff'; for (const [x, y] of [[-.06, -.12], [.08, -.18], [0, -.32]]) { c.beginPath(); c.arc(x, y, .032, 0, T); c.fill(); } c.fillStyle = l[(i + 2) % 5]; c.beginPath(); c.arc(0, -h * 1.7, .075, 0, T); c.fill(); c.stroke(); },
    witch(c, w, h) { c.fillStyle = '#3b2559'; c.beginPath(); c.ellipse(0, .02, w * 1.7, .085, 0, 0, T); c.fill(); c.stroke(); c.beginPath(); c.moveTo(-w * .85, .02); c.quadraticCurveTo(-w * .2, -h * .9, w * .4, -h * 1.8); c.quadraticCurveTo(w * .45, -h * .7, w * .85, .02); c.closePath(); c.fill(); c.stroke(); c.fillStyle = '#f58a2c'; c.beginPath(); c.moveTo(-w * .83, -.02); c.lineTo(w * .83, -.02); c.lineTo(w * .7, -.1); c.lineTo(-w * .7, -.1); c.fill(); },
    pilgrim(c, w, h) { c.fillStyle = '#33302f'; c.beginPath(); c.ellipse(0, .02, w * 1.55, .075, 0, 0, T); c.fill(); c.stroke(); c.beginPath(); c.moveTo(-w * .85, .02); c.lineTo(-w * .6, -h * 1.15); c.lineTo(w * .6, -h * 1.15); c.lineTo(w * .85, .02); c.closePath(); c.fill(); c.stroke(); c.fillStyle = '#efe6d6'; c.fillRect(-w * .82, -.1, w * 1.64, .09); c.strokeStyle = '#ffd23f'; c.lineWidth = .035; c.strokeRect(-.06, -.11, .12, .11); },
    green(c, w, h) { c.fillStyle = '#2b9348'; c.beginPath(); c.ellipse(0, .02, w * 1.45, .075, 0, 0, T); c.fill(); c.stroke(); c.beginPath(); c.moveTo(-w * .8, .02); c.lineTo(-w * .72, -h); c.lineTo(w * .72, -h); c.lineTo(w * .8, .02); c.closePath(); c.fill(); c.stroke(); c.fillStyle = '#16351f'; c.fillRect(-w * .79, -.1, w * 1.58, .09); c.strokeStyle = '#ffd23f'; c.lineWidth = .035; c.strokeRect(-.06, -.11, .12, .11); },
    stars(c, w, h) { c.fillStyle = '#2f62c9'; c.beginPath(); c.ellipse(0, .02, w * 1.45, .075, 0, 0, T); c.fill(); c.stroke(); for (let i = 0; i < 6; i++) { const a = -w * .74 + i * w * 1.48 / 6; c.fillStyle = i % 2 ? '#fff' : '#e0384a'; c.fillRect(a, -h * 1.2, w * 1.48 / 6 + .004, h * 1.2 + .02); } c.strokeRect(-w * .74, -h * 1.2, w * 1.48, h * 1.2 + .02); c.fillStyle = '#2f62c9'; c.fillRect(-w * .76, -.13, w * 1.52, .13); star(c, 0, -.065, .055, '#fff'); },
    ears(c, w, h) { for (const s of [-1, 1]) { c.save(); c.translate(s * w * .5, -.01); c.rotate(s * .2); c.fillStyle = '#fff'; c.beginPath(); c.ellipse(0, -h * .95, .095, h * .95, 0, 0, T); c.fill(); c.stroke(); c.fillStyle = '#ffb3d1'; c.beginPath(); c.ellipse(0, -h * .9, .045, h * .66, 0, 0, T); c.fill(); c.restore(); } c.strokeStyle = '#ff8fc0'; c.lineWidth = .05; c.beginPath(); c.moveTo(-w, .05); c.quadraticCurveTo(0, -.12, w, .05); c.stroke(); },
    hearts(c, w, h) { c.strokeStyle = '#e8345f'; c.lineWidth = .05; c.beginPath(); c.moveTo(-w, .05); c.quadraticCurveTo(0, -.12, w, .05); c.stroke(); for (const s of [-1, 1]) { c.lineWidth = .025; c.beginPath(); c.moveTo(s * w * .45, -.03); c.lineTo(s * w * .75, -h * .75); c.stroke(); const x = s * w * .75, y = -h * .85, r = .085; c.fillStyle = '#ff5d8f'; c.beginPath(); c.moveTo(x, y + r); c.bezierCurveTo(x - r * 2, y - r * .4, x - r * .9, y - r * 1.7, x, y - r * .6); c.bezierCurveTo(x + r * .9, y - r * 1.7, x + r * 2, y - r * .4, x, y + r); c.fill(); } },
    sun(c, w, h, i) { c.fillStyle = '#f2d28b'; c.beginPath(); c.ellipse(0, .02, w * 1.75, .1, 0, 0, T); c.fill(); c.stroke(); c.beginPath(); c.moveTo(-w * .82, .02); c.bezierCurveTo(-w * .8, -h * 1.05, w * .8, -h * 1.05, w * .82, .02); c.closePath(); c.fill(); c.stroke(); c.fillStyle = COLORS.confetti[i % 5]; c.beginPath(); c.moveTo(-w * .83, .03); c.lineTo(w * .83, .03); c.lineTo(w * .78, -.07); c.lineTo(-w * .78, -.07); c.fill(); } };
  function hat(c, p) {
    const s = get().hat, [y, w, h] = [[-.7, .27, .34], [-.68, .32, .3], [-.72, .25, .3]][p.shape]; p.hatNo ??= Math.floor(Math.random() * 60);
    c.save(); c.translate(0, y); c.rotate(-.08); c.strokeStyle = '#0a3a4a66'; c.lineWidth = .03; c.lineJoin = 'round'; HAT[s](c, w, h, p.hatNo); c.restore();
  }
  return { night, phase, easter, inUS: () => us, place(yes) { if (us !== yes) { us = yes; looked = 0; } }, step, behind, afloat, front, hat, find, birthday(day) { if ((day || '') !== born) { born = day || ''; looked = 0; } }, wish: d => wish(d || at || new Date()), hatNow: () => get().hat || '', name: () => (get(), name), pretend(d) { at = d ? new Date(d) : null; looked = 0; rockets = []; } };
})();
