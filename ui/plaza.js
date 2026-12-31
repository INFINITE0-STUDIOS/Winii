// Winii can also run on a second display, as the plaza or as the top half of dual screen mode
const ROLE = new URLSearchParams(location.search).get('role') || 'main'; document.body.dataset.role = ROLE;
// The living scene: water, bubbles, and the pips that gather around games.
const Plaza = (() => {
  const cv = document.getElementById('sea'), ctx = cv.getContext('2d');
  const calm = matchMedia('(prefers-reduced-motion:reduce)').matches;
  let W = 0, H = 0, mix = 0, wide = false, running = true, last = 0, t = 0, col = {};
  let deckTop = .4, stations = [], sel = 0, nextTalk = 2;
  let bubbles = [], bits = [], rings = [], scenes = [], nextScene = 7, me = '', greet = null; // bits: hearts, sparks, drops and Zs
  // The weather outside. ice goes from 0 to 1 as the water freezes over
  const SKY = { kind: '', amount: 0, night: false, stars: 0 }; let moonUp = 0, ice = 0, dark = 0, wet = 0, haze = 0, flash = 0, bolt = null, nextBolt = 4, falls = 'rain', known = false;
  const HATS = ['#e8455a', '#2f8fe0', '#f2a71b', '#25a18e', '#8a5be0', '#f06aa8'];
  const flakes = Array.from({ length: 170 }, () => ({ x: Math.random(), y: Math.random(), k: Math.random(), land: .1 + Math.random() * .9 })), stars = Array.from({ length: 70 }, () => ({ x: Math.random(), y: Math.random() ** 1.3 * .92, r: .5 + Math.random(), p: Math.random() * 6 }));
  const cracks = Array.from({ length: 9 }, (_, i) => { let x = -1 + (i + Math.random()) * 2 / 9, z = Math.random() * .8; const l = [[x, z]]; for (let n = 0; n < 5; n++) l.push([x += (Math.random() - .5) * .16, z += .02 + Math.random() * .09]); return l; }), splats = [];
  const images = new Map(), springs = new Map(); // springs: each game's size and squash, kept between redraws
  const R = (a, b) => a + Math.random() * (b - a), lerp = (a, b, k) => a + (b - a) * k;
  const HUES = ['#ff7a59', '#ffd23f', '#5ad1a0', '#ff8fc0', '#7aa8ff', '#b98cff', '#ffffff'];
  const newPip = (_, i) => ({ x: R(-1, 1), z: R(.1, 1), tx: 0, tz: .5, c: HUES[i % HUES.length], shape: i % 3, ph: R(0, 6), hop: 0, wait: R(0, 2), sp: R(.35, .6), size: R(.85, 1.15), face: 1, blink: R(1, 5), up: 0, vu: 0, vx: 0, vz: 0, lx: 0, ly: 0, happy: 0, nap: 0, dizzy: 0, shake: 0, moving: false, gait: 0, lift: 0, sq: 1, turned: -9, groove: 0, side: 1, trick: null, light: 0, rush: 1, pokes: 0, lean: 0, busy: null, held: false, fly: false });
  const pips = Array.from({ length: ROLE === 'plaza' ? 0 : 30 }, newPip);
  pips.forEach((p, i) => p.side = i % 2 ? 1 : -1);
  const air = Array.from({ length: 16 }, () => ({ x: Math.random(), y: Math.random(), r: R(.006, .022), s: R(.015, .04) }));

  function resize() { const d = Math.min(devicePixelRatio || 1, 2); W = innerWidth; H = innerHeight; cv.width = W * d; cv.height = H * d; ctx.setTransform(d, 0, 0, d, 0, 0); if (!running) draw(); }
  function recolor() { const s = getComputedStyle(document.body); for (const k of ['sky1', 'sky2', 'sea1', 'sea2', 'g1', 'g2']) col[k] = s.getPropertyValue('--' + k).trim(); }
  function img(url) {
    if (!url) return null;
    let i = images.get(url);
    if (!i) { if (images.size > 80) images.clear(); i = new Image(); i.src = url; images.set(url, i); }
    return i.complete && i.naturalWidth ? i : null;
  }
  const sceneH = () => H * lerp(deckTop + .02, .97, mix), horizon = () => sceneH() * lerp(.5, .36, mix);
  function project(x, z) { const p = .62 + .5 * z; return { x: W / 2 + x * W * .48 * (.72 + .34 * z), y: horizon() + (sceneH() - horizon()) * (.1 + .82 * z), s: Math.min(H, W * .6) * lerp(.052, .066, mix) * p }; }

  function assign(p, rush) {
    // More of the crowd goes to the selected game.
    const s = stations.length ? (Math.random() < .45 && stations[sel] ? stations[sel] : stations[Math.floor(Math.random() * stations.length)]) : { x: 0, z: .4 };
    const a = R(0, Math.PI * 2), solo = stations.length < 2;
    p.tx = Math.max(-1, Math.min(1, s.x + Math.cos(a) * (solo ? R(.2, .62) : R(.1, .2))));
    p.tz = Math.max(.04, Math.min(1, s.z + Math.sin(a) * (solo ? R(.25, .6) : R(.12, .3))));
    p.wait = rush ? R(0, .35) : R(2, 9);
  }
  function set(list, index, isWide) {
    const key = list.map(g => g.id).join() + isWide, changed = key !== set.key || index !== sel, picked = isWide && changed;
    set.key = key; wide = isWide; sel = index;
    stations = list.map((g, i) => {
      if (!springs.has(g.id)) springs.set(g.id, { size: 1, vs: 0, sq: 0, vq: 0 });
      const a = springs.get(g.id);
      if (list.length === 1) return { g, a, x: 0, z: .35 };
      const u = i / (list.length - 1) * 2 - 1;
      return { g, a, x: u * .84, z: i % 2 ? .86 : .3 };
    });
    if (picked) jiggle(sel); // sel is -1 when nothing is picked
    if (changed) { bubbles = bubbles.filter(b => !b.game); nextTalk = Math.min(nextTalk, t + 1.4); pips.forEach(p => { if (free(p) && Math.random() < .85) assign(p, true); }); }
  }
  function jiggle(i) { if (stations[i] && !calm) stations[i].a.vq = -5.5; } // first stretches tall, then wobbles out

  // ---------- talking ----------
  const pick = l => l[Math.floor(Math.random() * l.length)], recent = [];
  const free = p => !p.busy && !p.held && !p.fly && !p.nap && !p.dizzy;
  // Fills in the names, or gives null when a line needs one that isn't there
  function fill(line) {
    const g = stations[sel]?.g, game = g && g.name.length <= 26 ? g.name : null;
    if ((line.includes('{song}') && !short(M.song)) || (line.includes('{artist}') && !short(M.artist))) return null; line = line.replaceAll('{song}', short(M.song)).replaceAll('{artist}', short(M.artist));
    if ((line.includes('{me}') && !me) || (line.includes('{game}') && !game)) return null;
    return line.replaceAll('{me}', me).replaceAll('{game}', game).replaceAll('{n}', (g?.count || 0) + 1);
  }
  // A line from these lists that hasn't been said lately
  function line(...kinds) {
    let all = kinds.flatMap(k => LINES[k]).map(fill).filter(Boolean); if (ice > .5) { const dry = all.filter(x => !/water|wave|float|wet|splash|bubble/i.test(x) || LINES.snow.includes(x)); if (dry.length) all = dry; } const fresh = all.filter(x => !recent.includes(x)), x = pick(fresh.length ? fresh : all);
    recent.push(x); if (recent.length > 25) recent.shift(); return x;
  }
  function say(p, text, game) { bubbles = bubbles.filter(b => b.p !== p); bubbles.push({ p, text, game, until: t + Math.max(2, 1.5 + text.length * .055) }); }
  // All of them at once, for the New Year's countdown. An empty one ends it
  function chorus(text, long = 1.3) {
    if (text) { [...scenes].forEach(end); for (const p of pips) { p.nap = p.dizzy = 0; if (!p.held && !p.fly) { p.hop = 1; p.wait = 1.4; } } }
    bubbles = text ? pips.map(p => ({ p, text, together: true, until: t + long })) : []; nextTalk = nextScene = t + (text ? long + 1.7 : 8);
  }
  function shooter() { const l = pips.filter(p => !p.held && !p.fly); if (!l.length) return null; const p = pick(l), q = spot(p); p.hop = 1; p.wait = Math.max(p.wait, .8); return { x: q.x, y: q.y - q.s * .8 }; }
  function talk() {
    const s = stations[sel], near = pips.filter(p => free(p) && p.z > .3 && Math.abs(p.x - (s ? s.x : 0)) < .6); if (!near.length) return;
    const p = pick(near), hour = new Date().getHours(), kinds = ['chat'];
    if (greet) { if (!document.getElementById('overlay').hidden) return; say(p, line(greet)); greet = null; p.hop = 1; return; }
    if (hour >= 5 && hour < 11 && Math.random() < .3) kinds[0] = 'morning'; else if ((hour >= 23 || hour < 4) && Math.random() < .3) kinds[0] = 'night';
    if (s && Math.random() < .65) { kinds[0] = s.g.count > 1 && Math.random() < .5 ? 'again' : 'game'; if (s.g.fav) kinds.push('fav'); }
    if (M.song && Math.random() < .5) { kinds.splice(0, 9, 'music'); if (M.tier) kinds.push(M.tier); }
    else if (Math.random() < .22) kinds.splice(0, 9, 'refs'); // now and then, a game reference
    const out = SKY.kind || (SKY.night && SKY.stars > .5 ? 'stars' : ''); if (out && Math.random() < (SKY.kind ? .4 : .2)) kinds.splice(0, 9, out);
    if (Math.random() < .01) kinds.splice(0, 9, 'rare'); // about once every ten minutes
    say(p, line(...kinds), kinds[0] === 'game' || kinds[0] === 'again'); p.hop = 1;
  }
  // The name from Settings. They greet you once at the start, and again if the name changes.
  function hello(name) { name = (name || '').trim(); if (name === me) { hello.known = true; return; } greet = !name ? null : hello.known ? 'named' : 'hello'; me = name; hello.known = true; nextTalk = t + 1.5; }

  // ---------- things they do together ----------
  function go(p, x, z, rush = 1) { p.tx = Math.max(-1, Math.min(1, x)); p.tz = Math.max(.04, Math.min(1, z)); p.wait = 0; p.rush = rush; }
  const there = p => Math.hypot(p.tx - p.x, p.tz - p.z) < .03;
  const turn = (a, b) => { const d = b.x < a.x ? -1 : 1; face(a, d); face(b, -d); };
  function face(p, d) { if (p.face !== d && t - p.turned > .35) { p.face = d; p.turned = t; } } // never back and forth in a flash
  function start(who, run) { const s = { who, run, at: t }; who.forEach(p => p.busy = s); scenes.push(s); return s; }
  function end(s) { scenes = scenes.filter(x => x !== s); s.who.forEach(p => { if (p.busy === s) { p.busy = null; p.rush = 1; p.wait = R(.5, 2); assignLater(p); } }); }
  const assignLater = p => { const w = p.wait; assign(p, false); p.wait = w; };
  function leaveScene(p) { if (p.busy) end(p.busy); }
  function closest(a, n) { return pips.filter(p => p !== a && free(p)).sort((x, y) => Math.hypot(x.x - a.x, x.z - a.z) - Math.hypot(y.x - a.x, y.z - a.z)).slice(0, n); }
  function meet(a, b) { const side = b.x < a.x ? -1 : 1, x = Math.max(-.85, Math.min(.85, a.x)); go(a, x, Math.max(.3, a.z)); go(b, x + side * .085, Math.max(.3, a.z), 1.6); }
  function chat() {
    const a = pick(pips.filter(p => free(p) && Math.abs(p.x) < .85)), b = a && closest(a, 1)[0]; if (!b) return;
    const usable = LINES.talks.map(l => l.map(fill)).filter(l => l.every(Boolean)), script = pick(usable.filter(l => !recent.includes(l[0])).length ? usable.filter(l => !recent.includes(l[0])) : usable);
    recent.push(script[0]); meet(a, b); let i = 0, next = 0;
    start([a, b], s => {
      if (!next) { if ((there(a) && there(b)) || t - s.at > 4) { turn(a, b); next = t + .2; } return true; }
      turn(a, b); if (t < next) return true; if (i >= script.length) return false;
      const p = i % 2 ? b : a; say(p, script[i]); p.hop = .8; next = bubbles.at(-1).until - .25; i++; return true;
    });
  }
  function chase() {
    const a = pick(pips.filter(free)), b = a && closest(a, 1)[0]; if (!b) return; let laps = 0; say(a, line('chase'));
    start([a, b], () => {
      if (laps > 5) { if (Math.hypot(a.x - b.x, a.z - b.z) > .07) { go(a, a.x, a.z); go(b, a.x + .05, a.z, 3.4); return true; } say(b, line('caught')); a.hop = b.hop = 1; return false; }
      if (!laps || there(a)) { go(a, R(-.8, .8), R(.25, .95), 2.4); laps++; }
      go(b, a.x, a.z, 2.1); return true;
    });
  }
  function dance() {
    const a = pick(pips.filter(p => free(p) && Math.abs(p.x) < .7)), rest = a ? closest(a, 5) : []; if (rest.length < 4) return;
    const all = [a, ...rest], x = a.x, z = Math.max(.35, Math.min(.75, a.z)); let sung = 0;
    start(all, s => {
      const d = t - s.at; all.forEach((p, i) => { const k = i / all.length * Math.PI * 2 + Math.max(0, d - 1.5) * 1.5; go(p, x + Math.cos(k) * .13, z + Math.sin(k) * .15, 2.2); });
      if (d > 1.5 + sung * 2.4 && sung < 3) { say(pick(all), line('circle')); sung++; }
      if (d > 9) { all.forEach(p => p.hop = 1); return false; } return true;
    });
  }
  function five() {
    const a = pick(pips.filter(p => free(p) && Math.abs(p.x) < .85)), b = a && closest(a, 1)[0]; if (!b) return; meet(a, b); let hit = 0;
    start([a, b], s => {
      if (!hit) { if ((there(a) && there(b)) || t - s.at > 4) { turn(a, b); a.wait = b.wait = 2; a.hop = b.hop = 1; hit = t; } return true; }
      a.wait = b.wait = 1; if (hit > 0 && t - hit > .22) { const m = spot(a), n = spot(b); for (let i = 0; i < 7; i++) bit('spark', (m.x + n.x) / 2, (m.y + n.y) / 2 - m.s * .5, m.s); say(a, line('five')); hit = -t; }
      return hit > 0 || t + hit < 1.4;
    });
  }
  function doze() { const p = pick(pips.filter(p => free(p) && p.wait > 0 && p.z > .2)); if (!p || pips.filter(p => p.nap).length > 3) return; say(p, line('sleepy')); p.nap = R(14, 32); p.hop = 0; }
  function wake(p, how) { p.nap = 0; p.hop = 1; p.wait = R(1.5, 3); say(p, line(how)); }

  // ---------- dancing to music ----------
  // M follows what Spotify plays: how long a beat is and when one fell, kept in step with what Winii hears
  const M = { song: '', artist: '', period: 0, zero: 0, tier: '', mode: '', until: 0, beat: 0 }, clockNow = () => performance.now() / 1000;
  const short = n => { n = (n || '').split(/ [-(\[]|[(\[]/)[0].trim(); return n.length && n.length <= 26 ? n : ''; };
  const DANCES = { slow: ['sway', 'lights', 'pairs', 'sleepy'], mid: ['bob', 'circles', 'conga', 'danceoff'], fast: ['jump', 'mosh', 'flips', 'laps'] };
  function song(now) {
    const name = now?.playing ? now.title : ''; if (name === M.song) return; const had = M.song; M.song = name; M.artist = now?.playing ? now.artist.split(/[,;]/)[0].trim() : ''; M.period = 0; M.tier = ''; setMode('');
    if (name) { const p = pick(pips.filter(p => free(p) && p.z > .3)); if (p && t > 3) { say(p, line('newsong')); p.hop = 1; } } else if (had) pips.forEach(p => { if (free(p)) p.wait = R(.3, 2); });
  }
  function heard(bpm, ago) {
    if (!M.song) return; const p = 60 / bpm, at = clockNow() - ago - .028; // the trip from the sound to here
    if (!M.period || Math.abs(p / M.period - 1) > .06) { M.base = Math.ceil(beats()); M.period = p; M.zero = at; setMode(''); }
    else { const off = (at - M.zero) / M.period, miss = off - Math.round(off); const n = Math.floor((clockNow() - M.zero) / M.period); M.zero += n * M.period; M.period = lerp(M.period, p, .3); M.zero += miss * M.period * .35; M.base = (M.base || 0) + n; } // small corrections, so nobody stumbles
    const b = 60 / M.period, tier = b < (M.tier === 'slow' ? 93 : 90) ? 'slow' : b > (M.tier === 'fast' ? 127 : 130) ? 'fast' : 'mid'; if (tier !== M.tier) { M.tier = tier; setMode(''); if (tier !== 'slow') pips.forEach(p => { if (p.nap) p.nap = R(.3, 2.5); }); }
  }
  const beats = () => M.period ? (M.base || 0) + (clockNow() - M.zero) / M.period : 0;
  function setMode(mode) {
    scenes.filter(s => s.music).forEach(end); M.mode = mode; pips.forEach(p => { p.light = 0; p.trick = null; }); if (!mode) { M.until = 0; return; }
    const stage = pick([-.28, .28]), b0 = beats(), dancers = n => { const l = pips.filter(free).sort(() => Math.random() - .5).slice(0, n); return l.length >= Math.min(n, 4) ? l : []; }, group = (who, run) => { if (!who.length) return; const s = start(who, run); s.music = true; return s; };
    if (mode === 'lights') pips.forEach(p => { if (Math.random() < .65) p.light = 1 + Math.floor(R(0, 4)); });
    if (mode === 'sleepy') pips.filter(p => free(p) && p.z > .15).sort(() => Math.random() - .5).slice(0, 6).forEach((p, i) => { p.nap = R(12, 26); p.hop = 0; if (!i) say(p, line('sleepy')); });
    if (mode === 'pairs') { const l = dancers(10); for (let i = 0; i + 1 < l.length; i += 2) { const [a, b] = [l[i], l[i + 1]], x = -.72 + i / 2 * .36, z = i % 4 ? .75 : .4; let sent = 0; group([a, b], () => { const u = (beats() - b0) * Math.PI / 8 + i; go(a, x + Math.cos(u) * .05, z + Math.sin(u) * .05, 2); go(b, x - Math.cos(u) * .05, z - Math.sin(u) * .05, 2); turn(a, b); const n = Math.floor((beats() - b0) / 4); if (n > sent + (i ? 0 : 1)) { sent = n; const q = spot(a); bit('heart', q.x, q.y - q.s, q.s); } return true; }); } }
    if (mode === 'circles') for (const [x, z] of [[-.28, .68], [.28, .68]]) { const l = dancers(7); group(l, () => { const u = (beats() - b0) * Math.PI / 7; l.forEach((p, i) => { const k = u + i / l.length * Math.PI * 2; go(p, x + Math.cos(k) * .14, z + Math.sin(k) * .25, 3); }); return true; }); }
    if (mode === 'conga') { const l = dancers(10), at = u => [Math.cos(u) * .86, .7 + Math.sin(2 * u) * .29]; group(l, () => { const u = (beats() - b0) * .13; l.forEach((p, i) => go(p, ...at(u - i * .105), 3.2)); return true; }); if (l[0]) say(l[0], 'Conga!'); }
    if (mode === 'danceoff') {
      const l = dancers(12), [a, b, ...rest] = l; let turnNo = -1;
      group(l, () => {
        const n = beats() - b0, k = Math.floor(n / 8), act = k % 2 ? b : a, other = act === a ? b : a; go(a, stage - .07, .82, 2.6); go(b, stage + .07, .82, 2.6); rest.forEach((p, i) => { const g = Math.PI * (.08 + .84 * i / Math.max(1, rest.length - 1)); go(p, stage - Math.cos(g) * .24, .8 - Math.sin(g) * .34, 2.6); if (there(p)) face(p, p.x > stage ? -1 : 1); });
        if (n > 4 && k !== turnNo) { turnNo = k; if (n > 9) say(other, line('wow')); } if (n > 4 && !act.trick && Math.floor(n) % 2 === 0) act.trick = { from: Math.floor(n) + b0, long: 2, flip: Math.floor(n / 2) % 2 }; return true;
      });
    }
    if (mode === 'mosh') { const l = dancers(12); let last = -1; group(l, () => { const n = Math.floor(beats()); if (n !== last) { last = n; l.forEach(p => { p.tx = stage + R(-.13, .13); p.tz = R(.55, 1); p.wait = 0; p.rush = 4.5; p.lean += R(-.5, .5); }); const [p, q] = [pick(l), pick(l)]; if (Math.hypot(p.x - q.x, p.z - q.z) < .12 && p !== q) { const m = spot(p); for (let i = 0; i < 4; i++) bit('spark', m.x, m.y - m.s * .5, m.s * .8); } } return true; }); }
    if (mode === 'laps') { const l = dancers(14); const s = group(l, () => { const u = (beats() - b0) * -.2; l.forEach((p, i) => { const k = u + i / l.length * Math.PI * 2; go(p, Math.cos(k) * .88, .58 + Math.sin(k) * .4, 5); }); return true; }); if (s) s.running = true; }
  }
  // Called every frame: picks the next dance, and starts flips on the beat
  function party() {
    if (!M.period || !M.song) { M.beat = 0; return; } const b = beats(), whole = Math.floor(b);
    if (whole !== M.beat) {
      M.beat = whole;
      if (b >= M.until) { const l = calm ? [M.tier === 'slow' ? 'sway' : 'bob'] : DANCES[M.tier].filter(d => d !== M.mode); setMode(pick(l)); M.until = whole + (M.tier === 'slow' ? 24 : M.tier === 'mid' ? 32 : 40); }
      if (M.mode === 'flips' && whole % 2 === 0) pips.filter(p => free(p) && !p.trick).sort(() => Math.random() - .5).slice(0, 7).forEach(p => p.trick = { from: b, long: 2, flip: Math.random() < .5 });
    }
    for (const p of pips) if (p.trick && b > p.trick.from + p.trick.long) p.trick = null;
  }
  // How a critter moves with the beat right now: up, tilt, squash, sideways, and how far around it has spun
  function dancing(p) {
    if (!M.period) return null; const b = beats() + (p.size - 1) * .12, f = b - Math.floor(b), bounce = Math.abs(Math.sin(Math.PI * f)), press = Math.exp(-f * 7), sway = Math.sin(Math.PI * b), o = { up: 0, tilt: 0, sq: 1, side: 0, spin: 0, turn: 0 };
    if (M.tier === 'slow') { o.tilt = sway * .24; o.side = sway * .1; o.sq = 1 + .03 * Math.sin(2 * Math.PI * b); }
    else if (M.tier === 'mid') { const mode = M.mode === 'bob' || !p.busy; o.up = bounce * .24; o.sq = 1.05 - press * .16; o.side = mode ? sway * .3 * p.side : 0; o.tilt = mode ? sway * .1 * p.side : M.mode === 'conga' ? sway * .3 : 0; }
    else { const big = M.mode === 'jump' ? .75 : .38; o.up = bounce * big; o.sq = 1.08 - press * .24; o.tilt = M.mode === 'jump' ? 0 : sway * .1; }
    if (p.trick) { const k = Math.max(0, Math.min(1, (beats() - p.trick.from) / p.trick.long)); o.up = Math.sin(k * Math.PI) * (p.trick.flip ? 1.25 : .7); if (p.trick.flip) o.turn = k * Math.PI * 2 * p.side; else o.spin = k * Math.PI * 4; }
    return o;
  }

  // ---------- walking to and from another display ----------
  let made = 30, lazy = false; const api = {};
  let none = false; // turned off in Settings
  function critters(show) { if (none === !show) return; none = !show; if (none) { mouse.held = null; crowd(0); } else if (ROLE === 'top') crowd(30); }
  function crowd(n, gently) { if (none) n = 0; else if (gently && pips.length) return; while (pips.length > n) { const p = pips.pop(); leaveScene(p); bubbles = bubbles.filter(b => b.p !== p); } while (pips.length < n) { const p = newPip(0, made++); p.side = made % 2 ? 1 : -1; pips.push(p); } }
  // Up to n of them head for one edge: whoever was following the pointer, or else the few closest to that edge
  function sendOff(side, n) {
    const able = pips.filter(p => !p.held && !p.fly && !p.dizzy && !p.leaving), fans = able.filter(p => t - (p.fanAt ?? -99) < 5), go = (n > 50 ? able : fans.length ? fans : able.filter(p => !p.nap).sort((a, b) => (b.x - a.x) * side).slice(0, 3)).slice(0, n);
    go.forEach(p => { leaveScene(p); p.nap = 0; p.leaving = side; p.trick = null; }); return go.length;
  }
  function arrive(d, side) { if (none) return; const p = { ...newPip(0, 0), c: d.c, shape: d.shape, size: d.size, x: side * 1.04, z: d.z, side: d.side || 1 }; pips.push(p); p.fanAt = t; go(p, side * R(.35, .8), Math.max(.1, Math.min(1, d.z + R(-.2, .2))), 1.8); }

  // ---------- the mouse ----------
  const mouse = { x: 0, y: 0, on: false, moved: -9, held: null, over: null, trail: [], took: false, rub: 0, dir: 0, rubAt: 0 };
  function spot(p) { const q = project(p.x, p.z), s = q.s * p.size; return { x: q.x, y: q.y - p.up, s }; }
  // Where on the water a point on the screen is
  function water(x, y) {
    const z = Math.max(.04, Math.min(1, ((y - horizon()) / (sceneH() - horizon()) - .1) / .82));
    return { x: Math.max(-1.02, Math.min(1.02, (x - W / 2) / (W * .48 * (.72 + .34 * z)))), z };
  }
  // The critter under the pointer, unless a game is in front of it
  function touch(x, y) {
    const p = pips.filter(p => { const q = spot(p); return Math.abs(x - q.x) < q.s * .52 && y < q.y + q.s * .12 && y > q.y - q.s * 1.08; }).sort((a, b) => b.z - a.z)[0]; if (!p) return null;
    const g = wide ? hit(x, y) : -1; return g >= 0 && stations[g].z > p.z ? null : p;
  }
  function bit(kind, x, y, s, c) { if (bits.length < 90) bits.push({ kind, x, y, s, c, vx: R(-1, 1) * s * (kind === 'heart' || kind === 'z' ? .3 : 2), vy: -s * (kind === 'heart' || kind === 'z' ? R(.7, 1.1) : R(1.5, 3.4)), life: 0, max: kind === 'z' ? 2 : kind === 'heart' ? 1.4 : .7, r: R(.8, 1.2) }); }
  function pet(p) {
    const was = p.happy > 0; p.happy = 2; const q = spot(p); bit('heart', q.x + R(-.3, .3) * q.s, q.y - q.s, q.s);
    if (!was) { say(p, line(p.nap ? 'petAsleep' : 'pet')); Sound.play('move', 12); }
  }
  function poke(p) {
    if (p.dizzy) return say(p, line('dizzy'));
    Sound.play('move', Math.floor(R(5, 13))); p.pokes = t - (p.poked || -9) < 3 ? p.pokes + 1 : 1; p.poked = t;
    if (p.nap) return wake(p, 'woken');
    p.hop = 1; p.wait = Math.max(p.wait, 2.5); say(p, line(p.pokes > 3 ? 'pokes' : 'poke'));
  }
  function drop(p, thrown) {
    p.held = false; mouse.held = null; cv.style.cursor = ''; p.fly = true; p.vu = p.vx = p.vz = 0;
    const a = mouse.trail[0], b = mouse.trail.at(-1), dt = a && b ? (b.t - a.t) / 1000 : 0;
    if (thrown && dt > .01 && performance.now() - b.t < 90) {
      const cap = v => Math.max(-2.6 * H, Math.min(2.6 * H, v)), vx = cap((b.x - a.x) / dt), vy = cap((b.y - a.y) / dt);
      p.vx = vx / (W * .48); p.vu = Math.max(0, -vy) * .75; p.vz = vy > 0 ? vy / H * .5 : 0;
    }
    p.flung = Math.hypot(p.vx * W * .48, p.vu) > H * .5; if (p.flung) say(p, line('thrown'));
  }
  function land(p) {
    const hard = -p.vu, q = project(p.x, p.z), big = Math.min(1, hard / (H * 1.1)); p.up = 0;
    if (hard > H * .12) { rings.push({ x: p.x, z: p.z, at: t, big }); for (let i = 0; i < 3 + big * 9; i++) bit('drop', q.x + R(-.3, .3) * q.s, q.y, q.s * (.6 + big * .6)); Sound.play('move', -8); }
    if (hard > H * .35) { p.vu = hard * .42; p.vx *= .6; p.vz *= .5; return; } // bounces
    p.fly = false; p.vu = p.vx = p.vz = 0; p.hop = 0; p.wait = R(1.5, 3); say(p, line(p.dizzy ? 'dizzy' : p.flung ? 'landed' : 'set')); p.flung = false;
  }
  cv.addEventListener('pointerdown', e => {
    mouse.took = false; if (e.button !== 0) return; const p = touch(e.clientX, e.clientY); if (!p) return;
    Object.assign(mouse, { took: true, held: p, x: e.clientX, y: e.clientY, sx: e.clientX, sy: e.clientY, trail: [], petted: false, rub: 0, dir: 0 }); cv.setPointerCapture(e.pointerId);
  });
  cv.addEventListener('pointermove', e => {
    const dx = e.clientX - mouse.x, dy = e.clientY - mouse.y, now = performance.now(); Object.assign(mouse, { x: e.clientX, y: e.clientY, on: true, moved: t });
    const p = mouse.held;
    if (p) {
      // Being whirled around fast for about a second makes it dizzy; one quick throw doesn't
      if (p.held && (p.shake += Math.hypot(dx, dy) / H) > 2.4) { if (!p.dizzy) { say(p, line('dizzy')); Sound.play('move', -5); } p.dizzy = 5; p.shake = 2.4; }
      mouse.trail.push({ x: e.clientX, y: e.clientY, t: now }); while (mouse.trail.length > 2 && now - mouse.trail[0].t > 90) mouse.trail.shift();
      // With a finger, rubbing back and forth in place is petting, so picking one up takes a bigger move
      const finger = e.pointerType === 'touch'; if (finger && !p.held && Math.abs(dx) > 1) { const d = Math.sign(dx); if (d !== mouse.dir) { mouse.dir = d; if (now - mouse.rubAt > 700) mouse.rub = 0; mouse.rubAt = now; if (++mouse.rub >= 4) { pet(p); mouse.petted = true; } } }
      if (!p.held && !mouse.petted && Math.hypot(e.clientX - mouse.sx, e.clientY - mouse.sy) > (finger ? 34 : 6)) { leaveScene(p); p.held = true; p.fly = false; p.nap = 0; p.hop = 0; cv.style.cursor = 'grabbing'; say(p, line('held')); Sound.play('move', 7); }
      return;
    }
    const over = touch(e.clientX, e.clientY); if (over !== mouse.over) { mouse.over = over; mouse.rub = 0; mouse.dir = 0; cv.style.cursor = over ? 'grab' : ''; }
    // Rubbing back and forth over one is petting
    if (over && Math.abs(dx) > 1) { const d = Math.sign(dx); if (now - mouse.rubAt > 700) mouse.rub = 0; if (d !== mouse.dir) { mouse.dir = d; mouse.rubAt = now; if (++mouse.rub >= 4) pet(over); } }
  });
  const letGo = tossed => { const p = mouse.held; if (!p) return; if (p.held) drop(p, tossed); else { mouse.held = null; if (tossed && !mouse.petted) poke(p); } };
  cv.addEventListener('pointerup', () => letGo(true)); cv.addEventListener('pointercancel', () => letGo(false)); addEventListener('blur', () => letGo(false));
  cv.addEventListener('pointerleave', () => { if (!mouse.held) { mouse.on = false; mouse.over = null; cv.style.cursor = ''; } });

  function weather(w) {
    Object.assign(SKY, { kind: '', amount: 0, night: false, stars: 0, south: false }, w); if (SKY.kind) falls = SKY.kind; if (known && w) return; known = !!w; if (!w) return;
    ice = +(SKY.kind === 'snow'); dark = +SKY.night; haze = +(SKY.kind === 'fog'); wet = SKY.kind && SKY.kind !== 'fog' ? SKY.amount : 0; // already like that when Winii opens
  }
  function skyStep(dt) {
    const to = (v, goal, secs) => calm ? goal : v < goal ? Math.min(goal, v + dt / secs) : Math.max(goal, v - dt / secs), pour = SKY.kind && SKY.kind !== 'fog' && (falls === SKY.kind);
    const hour = new Date().getHours(); moonUp = to(moonUp, +(known ? SKY.night : hour >= 19 || hour < 6), 4); // the weather knows when the sun sets, and without it the clock decides
    ice = to(ice, +(SKY.kind === 'snow'), 5); dark = to(dark, +SKY.night, 4); haze = to(haze, +(SKY.kind === 'fog'), 5); wet = to(wet, pour ? SKY.amount : 0, 4); flash = Math.max(0, flash - dt * 1.6);
    if (wet > 0 && !calm) flakes.forEach((f, i) => {
      if (i > flakes.length * wet) return; const snow = falls === 'snow'; f.y += dt * (snow ? .07 + f.k * .09 : 1.25 + f.k * .5); f.x += dt * (snow ? Math.sin(t * .8 + f.k * 9) * .018 : -.09);
      const floor = (horizon() + (sceneH() - horizon()) * f.land) / sceneH(); if (f.y > floor) { if (!snow && splats.length < 60) splats.push({ x: f.x * W, y: floor * sceneH(), at: t, k: f.land }); f.y = -Math.random() * .15; f.x = Math.random() * 1.1; }
    });
    while (splats.length && t - splats[0].at > .45) splats.shift();
    if (SKY.kind === 'storm' && !calm && t > nextBolt) {
      nextBolt = t + R(9, 22); flash = 1; let x = R(.12, .88) * W, y = 0; const l = [[x, y]], hz = horizon(); while (y < hz) l.push([x += R(-.03, .03) * W, y += hz * R(.12, .24)]); bolt = l;
      pips.filter(p => free(p) && !p.nap).slice(0, 14).forEach(p => { if (Math.random() < .6) p.hop = 1; }); const p = pick(pips.filter(p => free(p) && p.z > .3)); if (p) say(p, line('storm'));
    }
  }
  function drawSky(hz) {
    if (dark > .01) for (const s of stars) { const a = dark * Math.max(.3, SKY.stars || .3) * (.55 + .45 * Math.sin(t * 1.3 + s.p)), x = s.x * W, y = s.y * hz, r = H * .0032 * s.r; ctx.globalAlpha = a; ctx.fillStyle = '#fff6cf'; ctx.beginPath(); for (let i = 0; i < 8; i++) { const b = i * Math.PI / 4, d = i % 2 ? r * .42 : r * 1.7; ctx.lineTo(x + Math.cos(b) * d, y + Math.sin(b) * d); } ctx.closePath(); ctx.fill(); ctx.strokeStyle = '#26507a55'; ctx.lineWidth = .6; ctx.stroke(); }
    ctx.globalAlpha = 1;
    if (flash > .02 && bolt) { ctx.globalAlpha = Math.min(1, flash * 1.4); ctx.lineJoin = 'round'; for (const [c, w] of [['#ffffff66', .012], ['#fff3b0', .004]]) { ctx.strokeStyle = c; ctx.lineWidth = H * w; ctx.beginPath(); bolt.forEach(q => ctx.lineTo(...q)); ctx.stroke(); } ctx.fillStyle = '#ffffff'; ctx.globalAlpha = flash * .16; ctx.fillRect(0, 0, W, hz); ctx.globalAlpha = 1; }
  }
  function drawIce(hz, sh) {
    if (ice < .01) return; ctx.globalAlpha = ice; let g = ctx.createLinearGradient(0, hz, 0, sh); g.addColorStop(0, '#f1faffe0'); g.addColorStop(.5, '#cbe9f8cc'); g.addColorStop(1, '#a9d6eec4'); ctx.fillStyle = g; ctx.fillRect(0, hz, W, H - hz);
    ctx.save(); ctx.beginPath(); ctx.rect(0, hz, W, H - hz); ctx.clip(); ctx.fillStyle = '#ffffff4d'; for (let i = 0; i < 6; i++) { const x = W * (i / 5 - .05), w = W * (.018 + (i % 3) * .016), d = (sh - hz) * .7; ctx.beginPath(); ctx.moveTo(x + d, hz); ctx.lineTo(x + d + w, hz); ctx.lineTo(x + w * 1.8, sh); ctx.lineTo(x, sh); ctx.fill(); } ctx.restore();
    ctx.lineJoin = ctx.lineCap = 'round'; for (const [c, off, w] of [['#6fa9c99c', 1.5, .0022], ['#ffffffd9', 0, .0022]]) { ctx.strokeStyle = c; ctx.lineWidth = H * w; for (const l of cracks) { ctx.beginPath(); l.forEach(([x, z]) => { const q = project(x, z); ctx.lineTo(q.x, q.y + off); }); ctx.stroke(); } }
    ctx.fillStyle = '#ffffff'; ctx.beginPath(); ctx.moveTo(0, hz + H * .006); for (let x = 0; x <= W + 20; x += 20) ctx.lineTo(x, hz - H * (.006 + .005 * Math.sin(x * .011) + .003 * Math.sin(x * .031 + 2))); ctx.lineTo(W, hz + H * .006); ctx.fill(); ctx.globalAlpha = 1; // a bank of snow along the far edge
  }
  function drawFall(hz, sh) {
    if (haze > .01) for (let i = 0; i < 7; i++) { const x = ((i * .19 + t * .008 * (1 + i % 3)) % 1.4 - .2) * W, y = hz + (sh - hz) * (-.25 + (i * .37) % 1.1), r = W * (.2 + (i % 3) * .05); ctx.save(); ctx.translate(x, y); ctx.scale(1, .22); const g = ctx.createRadialGradient(0, 0, 0, 0, 0, r); g.addColorStop(0, `rgba(238,246,250,${.6 * haze})`); g.addColorStop(1, 'rgba(238,246,250,0)'); ctx.fillStyle = g; ctx.beginPath(); ctx.arc(0, 0, r, 0, 7); ctx.fill(); ctx.restore(); }
    if (wet < .01) return; const n = flakes.length * wet;
    if (falls === 'snow') for (let i = 0; i < n; i++) { const f = flakes[i], r = H * (.0022 + f.k * .0036); ctx.globalAlpha = .75 + f.k * .25; ctx.fillStyle = '#fff'; ctx.strokeStyle = '#7fb0cc66'; ctx.lineWidth = .7; ctx.beginPath(); ctx.arc(f.x * W, f.y * sh, r, 0, 7); ctx.fill(); ctx.stroke(); }
    else { ctx.lineCap = 'round'; ctx.strokeStyle = '#d3efffb0'; ctx.lineWidth = Math.max(1.3, H * .0022); ctx.beginPath(); for (let i = 0; i < n; i++) { const f = flakes[i], l = H * (.02 + f.k * .018); ctx.moveTo(f.x * W, f.y * sh); ctx.lineTo(f.x * W + l * .1, f.y * sh - l); } ctx.stroke(); for (const s of splats) { const u = (t - s.at) / .45, r = H * .012 * (.5 + s.k) * (.3 + u); ctx.strokeStyle = `rgba(255,255,255,${(1 - u) * .75})`; ctx.beginPath(); ctx.ellipse(s.x, s.y, r, r * .32, 0, 0, 7); ctx.stroke(); } }
    ctx.globalAlpha = 1;
  }
  // A little knit hat, sitting on whatever shape of head it is
  function drawHat(p, winter) {
    const grow = winter ? 1 : Math.min(1, Math.max(0, ice * 1.6 - (p.ph0 ??= Math.random() * .5))); if (grow <= 0) return; if (!p.hat) { const l = HATS.filter(c => c !== p.c); p.hat = l[Math.floor(Math.random() * l.length)]; }
    const [y, w, h] = [[-.7, .27, .34], [-.68, .32, .3], [-.72, .25, .3]][p.shape]; ctx.save(); ctx.translate(0, y); ctx.rotate(-.1); ctx.scale(grow, grow); ctx.strokeStyle = '#0a3a4a66'; ctx.lineWidth = .03; ctx.lineJoin = 'round';
    ctx.fillStyle = p.hat; ctx.beginPath(); ctx.moveTo(-w, 0); ctx.bezierCurveTo(-w, -h * 1.25, w, -h * 1.25, w, 0); ctx.closePath(); ctx.fill(); ctx.stroke(); ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(0, -h * 1.02, .1, 0, 7); ctx.fill(); ctx.stroke(); ctx.beginPath(); ctx.roundRect(-w - .05, -.07, w * 2 + .1, .15, .07); ctx.fill(); ctx.stroke(); ctx.restore();
  }
  // Helping to choose a game: they hop about while it's going, and cheer when it stops
  function choose(done) {
    const l = pips.filter(p => free(p) && !p.nap); if (done) { l.forEach(p => { if (Math.random() < .8) { p.hop = 1; p.wait = 2.5; p.happy = R(1, 2.6); } }); const s = project(0, .35); for (let i = 0; i < 26; i++) bit('spark', s.x + R(-1, 1) * W * .1, s.y - H * R(.02, .16), s.s * 1.2); bubbles = []; const p = pick(l.filter(p => p.z > .3)); if (p) say(p, line('chosen')); nextTalk = t + 5; return; }
    for (let i = 0; i < 5; i++) { const p = pick(l); if (p) { p.hop = 1; p.wait = Math.max(p.wait, 1.5); face(p, p.x > 0 ? -1 : 1); } } nextTalk = t + 3; if (bubbles.length < 2 && Math.random() < .5) { const p = pick(l.filter(p => p.z > .3)); if (p) say(p, line('choosing')); }
  }
  function step(dt) {
    t += dt; skyStep(dt); Seasons.step(dt, t, calm); mix = calm ? +wide : lerp(mix, +wide, Math.min(1, dt * 7));
    const seen = mouse.on && t - mouse.moved < 5, aim = seen ? water(mouse.x, mouse.y) : null;
    party(); let near = seen ? pips.filter(p => p.fan).length : 0;
    for (const s of [...scenes]) if (s.who.some(p => p.busy !== s || p.held || p.fly) || s.run(s) === false || (t - s.at > 25 && !s.music)) end(s);
    for (const p of [...pips]) {
      if (p.leaving) { p.moving = true; p.ph += dt * 13; face(p, p.leaving); p.x += p.leaving * dt * (.55 + p.sp * .5); if (Math.abs(p.x) > 1.05 && Math.sign(p.x) === p.leaving) { pips.splice(pips.indexOf(p), 1); bubbles = bubbles.filter(b => b.p !== p); api.onGone?.({ c: p.c, shape: p.shape, size: p.size, z: p.z, side: p.side }); } continue; }
      p.moving = false; p.blink -= dt; if (p.blink < -.12) p.blink = R(2, 6);
      p.happy = Math.max(0, p.happy - dt); p.shake = Math.max(0, p.shake - dt * 1.5);
      // Eyes go to the pointer when it is close by
      const q = spot(p), ex = mouse.x - q.x, ey = mouse.y - (q.y - q.s * .45), far = Math.hypot(ex, ey), look = seen && !p.nap && far < W * .16, k = Math.min(1, dt * 9);
      p.lx = lerp(p.lx, look ? ex / Math.max(far, q.s) : 0, k); p.ly = lerp(p.ly, look ? ey / Math.max(far, q.s) : 0, k);
      if (p.held) {
        const hang = q.s * .55, w = water(mouse.x, mouse.y + hang), old = p.x; p.x = w.x; p.z = w.z;
        p.up = Math.max(0, project(p.x, p.z).y - mouse.y - hang); p.lean = lerp(p.lean, Math.max(-.6, Math.min(.6, (old - p.x) / Math.max(dt, .001) * .35)), k * .4); continue;
      }
      p.lean = lerp(p.lean, p.dizzy ? Math.sin(t * 4.5) * .28 : 0, k);
      if (p.fly) {
        p.vu -= H * 2.6 * dt; p.up += p.vu * dt; p.x += p.vx * dt; p.z += p.vz * dt; p.lean = Math.max(-.7, Math.min(.7, p.vx * .3));
        if (Math.abs(p.x) > 1) { p.x = Math.sign(p.x); p.vx *= -.6; } if (p.z > 1 || p.z < .04) { p.z = Math.max(.04, Math.min(1, p.z)); p.vz = 0; }
        if (p.up <= 0 && p.vu < 0) land(p); continue;
      }
      if (p.dizzy) { p.dizzy = Math.max(0, p.dizzy - dt); p.hop = 0; p.wait = 1.5; if (!p.dizzy) say(p, line('steady')); continue; } // sways on the spot until it passes
      if (p.nap) { p.nap -= dt; if (Math.random() < dt * .8) bit('z', q.x + q.s * .3, q.y - q.s * .8, q.s); if (p.nap <= 0) wake(p, 'rested'); continue; }
      if (p === mouse.over || p === mouse.held || p.happy > 0) { p.hop = Math.max(0, p.hop - dt * 2.2); if (p.happy > 0 && !p.hop && !calm) p.hop = 1; if (!p.busy) { p.wait = Math.max(p.wait, .6); if (look && Math.abs(ex) > q.s * .3) face(p, ex < 0 ? -1 : 1); } if (p.wait > 0) continue; }
      if (!look) p.fan = false;
      else if (!p.busy) {
        if (p.wait > 0 && Math.abs(ex) > q.s * .3) face(p, ex < 0 ? -1 : 1);
        // A few come along after the pointer, and stop just short of it
        if (!p.fan && near < 5 && Math.random() < dt * .9) { p.fan = true; near++; p.fanAt = t; p.fx = R(-.09, .09); p.fz = R(-.1, .1); }
        if (p.fan) p.fanAt = t; const fx = Math.max(-1, Math.min(1, aim.x + p.fx)), fz = Math.max(.04, Math.min(1, aim.z + p.fz)); // only places it can reach
        if (p.fan && Math.hypot(fx - p.x, fz - p.z) > .12) go(p, fx, fz, 1.5);
      }
      if (p.wait > 0) { p.wait -= dt; if (p.hop > 0) p.hop = Math.max(0, p.hop - dt * 2.2); else if (Math.random() < dt * .25) p.hop = 1; continue; }
      const dx = p.tx - p.x, dz = p.tz - p.z, d = Math.hypot(dx, dz);
      if (d < (p.busy ? .004 : .02)) { if (p.busy) p.wait = .15; else { p.rush = 1; assign(p, false); } continue; }
      const v = Math.min(d, p.sp * p.rush * dt * (calm ? 3 : 1)); p.x += dx / d * v; p.z += dz / d * v; if (Math.abs(dx) > .006) face(p, dx < 0 ? -1 : 1); p.hop = Math.max(0, p.hop - dt * 4); p.ph += dt * 11; p.moving = true;
    }
    // Hops, steps and squashes all blend into each other, so changing what a critter does never makes it jump on screen
    for (const p of pips) {
      const dances = M.period && !p.held && !p.fly && !p.nap && !p.dizzy && (p.busy ? p.busy.music && !p.busy.running : !p.moving); p.groove = lerp(p.groove, +!!dances, Math.min(1, dt * 5));
      p.gait = lerp(p.gait, +p.moving, Math.min(1, dt * 10)); const k = Math.min(1, dt * 22);
      p.lift = lerp(p.lift, p.held || p.fly || p.nap ? 0 : p.gait * Math.abs(Math.sin(p.ph)) * .22 + (1 - p.gait) * Math.sin(p.hop * Math.PI) * .8, k);
      p.sq = lerp(p.sq, p.held ? 1.1 : p.fly ? 1.06 : p.nap ? .86 + Math.sin(t * 1.5 + p.ph) * .04 : 1 + p.gait * Math.sin(p.ph * 2) * .06 + (1 - p.gait) * Math.sin(t * 2.4 + p.ph) * .035, k);
    }
    stations.forEach((s, i) => {
      const a = s.a, goal = wide && i === sel ? 1.5 : 1, n = 4, d = dt / n;
      if (calm) { a.size = goal; return; }
      for (let k = 0; k < n; k++) { a.vs += (-190 * (a.size - goal) - 13 * a.vs) * d; a.size += a.vs * d; a.vq += (-330 * a.sq - 7 * a.vq) * d; a.sq += a.vq * d; }
    });
    for (const b of air) { b.y -= b.s * dt; if (b.y < -.05) { b.y = 1.05; b.x = Math.random(); } }
    for (const b of bits) { b.life += dt; b.x += b.vx * dt; b.y += b.vy * dt; if (b.kind === 'drop' || b.kind === 'spark') b.vy += b.s * 7 * dt; }
    bits = bits.filter(b => b.life < b.max); rings = rings.filter(r => t - r.at < 1);
    bubbles = bubbles.filter(b => t < b.until);
    if (t > nextTalk) { if (bubbles.length < 2) talk(); nextTalk = t + R(4, 8); }
    if (t > nextScene) { nextScene = t + R(5, 11); if (scenes.length < 3) pick(M.period ? [chat] : calm ? [chat, doze] : [chat, chat, chat, chase, dance, five, doze, doze])(); }
  }

  function rr(x, y, w, h, r) { ctx.beginPath(); ctx.roundRect(x, y, w, h, r); }
  function drawPip(p) {
    const q = project(p.x, p.z), s = q.s * p.size, dance = p.groove > .01 ? dancing(p) : null, w = p.groove, lift = p.up + (dance ? lerp(p.lift, dance.up, w) : p.lift) * s, sq = dance ? lerp(p.sq, dance.sq, w) : p.sq; if (dance) q.x += dance.side * w * s;
    ctx.fillStyle = '#04304033'; ctx.beginPath(); ctx.ellipse(q.x, q.y, s * .42 / (1 + p.up / H), s * .13 / (1 + p.up / H), 0, 0, 7); ctx.fill();
    ctx.save(); ctx.translate(q.x, q.y - lift); ctx.translate(0, -s * .45); ctx.rotate(p.lean + (dance ? dance.tilt * w + dance.turn : 0)); ctx.translate(0, s * .45); const round = dance?.spin ? Math.cos(dance.spin) : 1; ctx.scale(s * p.face / sq * (Math.abs(round) < .08 ? .08 : round), s * sq);
    const g = ctx.createRadialGradient(-.12, -.65, .05, 0, -.4, .7); g.addColorStop(0, '#fff'); g.addColorStop(.35, p.c); g.addColorStop(1, p.c);
    ctx.fillStyle = g; ctx.strokeStyle = '#0a3a4a55'; ctx.lineWidth = .035; ctx.beginPath();
    if (p.shape === 0) { ctx.moveTo(0, -1.02); ctx.bezierCurveTo(.12, -.78, .43, -.62, .42, -.33); ctx.bezierCurveTo(.42, .06, -.42, .06, -.42, -.33); ctx.bezierCurveTo(-.43, -.62, -.12, -.78, 0, -1.02); }
    else if (p.shape === 1) { ctx.moveTo(-.44, -.12); ctx.bezierCurveTo(-.5, -1.05, .5, -1.05, .44, -.12); for (let i = 0; i < 4; i++) ctx.quadraticCurveTo(.44 - .22 * i - .11, .1, .44 - .22 * (i + 1), -.12); }
    else { for (let i = 0; i <= 10; i++) { const a = -Math.PI / 2 + i * Math.PI / 5, r = i % 2 ? .34 : .54; ctx[i ? 'lineTo' : 'moveTo'](Math.cos(a) * r, -.44 + Math.sin(a) * r); } ctx.lineJoin = 'round'; ctx.closePath(); ctx.lineWidth = .16; ctx.strokeStyle = p.c; ctx.stroke(); }
    ctx.closePath(); ctx.fill(); if (p.shape !== 2) ctx.stroke();
    ctx.fillStyle = '#12303c'; const ey = p.blink < 0 ? .015 : .075;
    const lx = p.lx * p.face * .06, ly = p.ly * .05;
    ctx.strokeStyle = '#12303c'; ctx.lineWidth = .035; ctx.lineCap = 'round';
    if (p.dizzy) { for (const x of [-.09, .18]) { ctx.beginPath(); for (let a = 0; a <= 13; a += .5) ctx.lineTo(x + Math.cos(a - t * 9) * a * .0068, -.42 + Math.sin(a - t * 9) * a * .0068); ctx.lineWidth = .026; ctx.stroke(); } ctx.lineWidth = .035; } // swirls for eyes
    else if (p.nap || p.happy > 0) { const up = !p.nap; ctx.lineWidth = .04; for (const x of [-.08, .17]) { ctx.beginPath(); ctx.arc(x, up ? -.39 : -.45, .055, up ? 3.4 : .3, up ? 6 : 2.8); ctx.stroke(); } } // closed: happy or asleep
    else { ctx.beginPath(); ctx.ellipse(-.08 + lx, -.42 + ly, .045, ey, 0, 0, 7); ctx.fill(); ctx.beginPath(); ctx.ellipse(.17 + lx, -.42 + ly, .045, ey, 0, 0, 7); ctx.fill(); }
    const cap = Seasons.hatNow(); if (cap && cap !== 'knit') Seasons.hat(ctx, p); else if (ice > .01 || cap) drawHat(p, !!cap); ctx.fillStyle = ctx.strokeStyle = '#12303c'; ctx.lineWidth = p.nap || p.happy > 0 ? .04 : .035; ctx.lineCap = 'round';
    ctx.beginPath(); if (p.held || p.fly || p.dizzy) { ctx.ellipse(.045 + lx, -.27, .045, .055, 0, 0, 7); ctx.fill(); } else { ctx.arc(.045 + lx * .6, -.31 + ly * .5, .06, .3, 2.8); ctx.stroke(); }
    ctx.restore();
    if (p.light && dance) { // a little glowing stick, waved overhead
      const tilt = dance.tilt * w * 1.8 + p.lean, x = q.x + Math.sin(tilt) * s * .6 + s * .34 * p.side, y = q.y - lift - s * 1.25 + (1 - Math.cos(tilt)) * s * .4, c = ['#ffe27a', '#8ff0fa', '#ff9ccf', '#b6ff9e'][p.light - 1], r = s * .62 * w;
      if (r > 1) { ctx.strokeStyle = '#ffffffcc'; ctx.lineWidth = s * .05; ctx.lineCap = 'round'; ctx.beginPath(); ctx.moveTo(q.x + s * .3 * p.side, q.y - lift - s * .55); ctx.lineTo(x, y); ctx.stroke(); const glow = ctx.createRadialGradient(x, y, 0, x, y, r); glow.addColorStop(0, '#fff'); glow.addColorStop(.22, c); glow.addColorStop(.3, c + '88'); glow.addColorStop(1, c + '00'); ctx.fillStyle = glow; ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.fill(); }
    }
    if (p.dizzy) for (let i = 0; i < 3; i++) { // little stars going around its head
      const a = t * 5 + i * Math.PI * 2 / 3, x = q.x + Math.cos(a) * s * .55, y = q.y - lift - s * 1.05 + Math.sin(a) * s * .14, r = s * (.1 + Math.sin(a) * .025);
      ctx.fillStyle = '#ffd23f'; ctx.strokeStyle = '#0a3a4a88'; ctx.lineWidth = 1; ctx.beginPath(); for (let n = 0; n < 10; n++) { const b = -Math.PI / 2 + n * Math.PI / 5, d = n % 2 ? r * .45 : r; ctx.lineTo(x + Math.cos(b) * d, y + Math.sin(b) * d); } ctx.closePath(); ctx.fill(); ctx.stroke();
    }
  }
  // A name drawn big, where a game's logo would be: one line if it fits, or two
  function drawLabel(text, x, y, w, h) {
    const words = text.split(' '), font = f => `800 ${f}px Bahnschrift, "Segoe UI Variable Display", "Segoe UI", sans-serif`; let best = null;
    for (let cut = words.length; cut >= Math.ceil(words.length / 2) || cut === words.length; cut--) { const lines = [words.slice(0, cut).join(' '), words.slice(cut).join(' ')].filter(Boolean); ctx.font = font(100); const f = Math.min(w / Math.max(...lines.map(l => ctx.measureText(l).width)) * 100, h * .8 / lines.length, h * .5); if (!best || f > best.f * 1.15) best = { f, lines }; if (cut <= 1) break; }
    ctx.save(); ctx.font = font(best.f); ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.lineJoin = 'round'; const g = ctx.createLinearGradient(x - w / 2, y, x + w / 2, y); g.addColorStop(0, col.g1); g.addColorStop(1, col.g2);
    best.lines.forEach((l, i) => { const at = y + (i - (best.lines.length - 1) / 2) * best.f * 1.02; ctx.shadowColor = '#032b3a99'; ctx.shadowBlur = 16; ctx.shadowOffsetY = 5; ctx.strokeStyle = g; ctx.lineWidth = best.f * .2; ctx.strokeText(l, x, at); ctx.shadowColor = 'transparent'; ctx.fillStyle = '#fff'; ctx.fillText(l, x, at); }); ctx.restore();
  }
  function drawStation(s, i) {
    const q = project(s.x, s.z), big = stations.length === 1, on = i === sel, bob = Math.sin(t * 1.6 + i) * H * .006;
    // Ripples on the water beneath the game
    ctx.globalAlpha = 1 - ice; for (let k = 0; k < 3; k++) { const f = ((t * .35 + k / 3) % 1); ctx.strokeStyle = `rgba(255,255,255,${(1 - f) * (on ? .8 : .3)})`; ctx.lineWidth = 2; ctx.beginPath(); ctx.ellipse(q.x, q.y, q.s * (1 + f * 3), q.s * (.3 + f * .8), 0, 0, 7); ctx.stroke(); } ctx.globalAlpha = 1;
    if (big && mix < .5) {
      const w = W * .3, h = sceneH() * .5, cy = sceneH() * .43 + bob, logo = img(s.g.art.logo) || img(s.g.art.box) || img(s.g.art.icon) || img(s.g.art.cover) || img(s.g.art.header);
      if (!logo && s.g.label) drawLabel(s.g.label, q.x, cy, W * .34, h);
      if (logo) { const k = Math.min(w / logo.naturalWidth, h / logo.naturalHeight), a = logo.naturalWidth * k, b = logo.naturalHeight * k; ctx.save(); ctx.shadowColor = '#032b3a99'; ctx.shadowBlur = 16; ctx.shadowOffsetY = 5; ctx.drawImage(logo, q.x - a / 2, cy - b / 2, a, b); ctx.restore(); }
      return;
    }
    // Floats and rocks on the water; the springs in s.a make it grow and wobble like jelly.
    const a = s.a, amp = calm ? 0 : 1, z = q.s * 3, wob = a.sq + amp * Math.sin(t * 2.3 + i * 1.9) * .025;
    const sx = a.size * (1 + wob), sy = a.size * (1 - wob), foot = q.y - q.s * .4;
    const cx = q.x + amp * Math.sin(t * .9 + i * 1.7) * W * .009, cy = foot - z * sy / 2 - amp * (1 + Math.sin(t * 1.5 + i * 2.1)) * H * .014;
    s.box = [cx - z * sx / 2, cy - z * sy / 2, z * sx, z * sy];
    ctx.save(); ctx.translate(cx, cy); ctx.rotate(amp * Math.sin(t * 1.1 + i * 1.3) * .1); ctx.scale(sx, sy);
    const r = z * .2, o = -z / 2;
    ctx.save(); ctx.shadowColor = '#032b3a88'; ctx.shadowBlur = 18; ctx.shadowOffsetY = 6; const back = ctx.createLinearGradient(o, o, -o, -o); back.addColorStop(0, col.g1); back.addColorStop(1, col.g2); ctx.fillStyle = back; rr(o, o, z, z, r); ctx.fill(); ctx.restore();
    ctx.save(); rr(o, o, z, z, r); ctx.clip();
    const l = artLayers(s.g), bg = img(l.banner ? null : l.bg), fg = img(l.top), fit = l.kind === 'whole' ? 1 : .82;
    if (bg) { const k = Math.max(z / bg.naturalWidth, z / bg.naturalHeight), w = bg.naturalWidth * k, b = bg.naturalHeight * k; ctx.drawImage(bg, -w / 2, -b / 2, w, b); }
    if (fg) { const k = Math.min(z * fit / fg.naturalWidth, z * .6 / fg.naturalHeight), w = fg.naturalWidth * k, b = fg.naturalHeight * k; ctx.drawImage(fg, -w / 2, -b / 2, w, b); }
    ctx.restore();
    if (on) { // the selection outline: a gradient ring just outside the icon
      const gap = z * .065, p = o - gap, ang = t * Math.PI / 4, ux = Math.cos(ang), uy = Math.sin(ang), len = -p * (Math.abs(ux) + Math.abs(uy)); // one turn every 8 seconds
      const e = ctx.createLinearGradient(-ux * len, -uy * len, ux * len, uy * len); e.addColorStop(0, col.g1); e.addColorStop(1, col.g2);
      ctx.lineWidth = z * .055; ctx.strokeStyle = e; rr(p, p, -2 * p, -2 * p, r + gap); ctx.stroke();
    } else { ctx.lineWidth = 3; ctx.strokeStyle = '#ffffffcc'; rr(o, o, z, z, r); ctx.stroke(); }
    ctx.restore();
  }
  function drawBubbles() {
    const f = Math.max(13, H * .021), h = f * 2.1, drawn = []; ctx.font = `600 ${f}px Bahnschrift, "Segoe UI", sans-serif`;
    for (const b of bubbles) {
      const q = spot(b.p), w = ctx.measureText(b.text).width + f * 1.6, x = Math.max(8, Math.min(W - w - 8, q.x - w / 2)); let y = Math.max(6, q.y - q.s * 1.35 - h);
      if (!b.together) for (let n = 0; n < 4; n++) { const o = drawn.find(o => x < o.x + o.w + 4 && x + w + 4 > o.x && y < o.y + h + 4 && y + h + 4 > o.y); if (!o) break; y = Math.max(6, o.y - h - f * .5); } // never on top of another one
      const at = Math.max(6, q.y - q.s * 1.35 - h); b.off = b.off === undefined ? y - at : lerp(b.off, y - at, .15); y = at + b.off; // slides out of the way
      drawn.push({ x, y, w }); const tip = Math.max(x + h / 2, Math.min(x + w - h / 2, q.x));
      ctx.fillStyle = '#fff'; rr(x, y, w, h, h / 2); ctx.fill();
      ctx.beginPath(); ctx.moveTo(tip - f * .4, y + h - 1); ctx.lineTo(tip, y + h + f * .55); ctx.lineTo(tip + f * .4, y + h - 1); ctx.fill();
      ctx.fillStyle = '#12303c'; ctx.textBaseline = 'middle'; ctx.fillText(b.text, x + f * .8, y + h / 2 + f * .06);
    }
  }
  function drawBit(b) {
    const k = b.life / b.max, r = b.s * .13 * b.r; ctx.save(); ctx.globalAlpha = Math.min(1, (1 - k) * 2); ctx.translate(b.x + (b.kind === 'heart' || b.kind === 'z' ? Math.sin(b.life * 4) * r : 0), b.y);
    if (b.kind === 'heart') { ctx.fillStyle = '#ff5d8f'; ctx.strokeStyle = '#fff'; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.moveTo(0, r); ctx.bezierCurveTo(-r * 2, -r * .4, -r * .9, -r * 1.7, 0, -r * .6); ctx.bezierCurveTo(r * .9, -r * 1.7, r * 2, -r * .4, 0, r); ctx.fill(); ctx.stroke(); }
    else if (b.kind === 'z') { ctx.font = `700 ${b.s * (.25 + k * .2)}px Bahnschrift, "Segoe UI", sans-serif`; ctx.lineWidth = 3; ctx.lineJoin = 'round'; ctx.strokeStyle = '#12303c99'; ctx.fillStyle = '#fff'; ctx.strokeText('z', 0, 0); ctx.fillText('z', 0, 0); }
    else { ctx.fillStyle = b.kind === 'spark' ? '#ffd23f' : '#ffffffcc'; ctx.beginPath(); ctx.arc(0, 0, r * (b.kind === 'spark' ? .6 : .5), 0, 7); ctx.fill(); }
    ctx.restore();
  }
  function draw() {
    const hz = horizon(), sh = sceneH();
    let g = ctx.createLinearGradient(0, 0, 0, hz); g.addColorStop(0, col.sky2); g.addColorStop(1, col.sky1); ctx.fillStyle = g; ctx.fillRect(0, 0, W, hz + 1); drawSky(hz); Seasons.night(ctx, W, H, hz, moonUp, SKY.south); Seasons.behind(ctx, W, H, hz, t);
    g = ctx.createLinearGradient(0, hz, 0, Math.max(sh, H)); g.addColorStop(0, col.sea1); g.addColorStop(.8, col.sea2); ctx.fillStyle = g; ctx.fillRect(0, hz, W, H - hz);
    // Light moving over the water
    ctx.strokeStyle = '#ffffff40'; ctx.lineWidth = Math.max(1.5, H * .003);
    for (let i = 0; i < 9; i++) { const y = hz + (sh - hz) * (.04 + (i / 9) ** 1.5), a = 3 + i * 1.6; ctx.beginPath(); for (let x = 0; x <= W; x += 24) ctx.lineTo(x, y + Math.sin(x * .012 / (1 + i * .12) + t * (.5 + i * .06) + i * 2) * a); ctx.stroke(); }
    drawIce(hz, sh); ctx.globalAlpha = 1 - ice;
    for (const b of air) {
      const x = b.x * W + Math.sin(t + b.x * 20) * 8, y = b.y * sh, r = b.r * H;
      ctx.fillStyle = '#ffffff2e'; ctx.strokeStyle = '#ffffff99'; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#ffffffcc'; ctx.beginPath(); ctx.ellipse(x - r * .38, y - r * .4, r * .22, r * .13, -.7, 0, 7); ctx.fill();
    }
    for (const r of rings) { const q = project(r.x, r.z), f = t - r.at; for (const k of [1, .6]) { ctx.strokeStyle = `rgba(255,255,255,${(1 - f) * .9})`; ctx.lineWidth = 2.5; ctx.beginPath(); ctx.ellipse(q.x, q.y, q.s * (.4 + f * (1.2 + r.big * 2) * k), q.s * (.13 + f * (.35 + r.big * .6) * k), 0, 0, 7); ctx.stroke(); } } ctx.globalAlpha = 1;
    [...pips.map(p => [p.held ? 9 : p.z, () => drawPip(p)]), ...stations.map((s, i) => [s.z, () => drawStation(s, i)]), ...Seasons.afloat(ctx, project, t, ice)].sort((a, b) => a[0] - b[0]).forEach(d => d[1]());
    drawFall(hz, sh); Seasons.front(ctx, W, H, sh, t); bits.forEach(drawBit); drawBubbles();
  }
  let turn_ = 0; // the one frame that's waiting, so hiding and showing Winii quickly can't leave two going
  function frame(now) { if (!running) return; turn_ = requestAnimationFrame(frame); if (lazy && now - last < 31) return; const dt = Math.min(.05, (now - last) / 1000); last = now; step(dt); draw(); }
  // Topmost game under the pointer, or -1
  const hit = (x, y) => stations.map((s, i) => [s, i]).filter(([s]) => s.box && x > s.box[0] && x < s.box[0] + s.box[2] && y > s.box[1] && y < s.box[1] + s.box[3]).sort((a, b) => b[0].z - a[0].z)[0]?.[1] ?? -1;
  function run(on) { if (on === running && last) return; running = on; cancelAnimationFrame(turn_); if (on) { last = performance.now(); turn_ = requestAnimationFrame(frame); } }
  addEventListener('resize', resize); recolor(); resize();
  return Object.assign(api, { chorus, shooter, weather, choose, sky: () => ({ ...SKY, ice, wet, dark, haze }), crowd, sendOff, arrive, calmly(v) { lazy = v; }, set, run, recolor, hit, jiggle, hello, critters, song, heard, touch, took: () => mouse.took, holding: () => !!mouse.held,
    debug: () => ({ pips, bubbles, bits, scenes, spot, M, beats, setMode, dancing, acts: { talk, chat, chase, dance, five, doze }, t }), deck(v) { deckTop = v; } });
})();
