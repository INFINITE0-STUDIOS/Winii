// Sound effects and the built-in menu music are synthesized here. A file in the music folder plays instead of the built-in music.
const Sound = (() => {
  let ac, fx, mus, timer = 0, bar = 0, mc, src = null, track = null, trackError, wantMusic = false, hushed = false;
  const opts = { sound: true, music: true };
  function init() {
    if (ac) return;
    ac = new AudioContext();
    fx = ac.createGain(); fx.gain.value = .5; fx.connect(ac.destination);
    mus = ac.createGain(); mus.gain.value = 0; mus.connect(ac.destination);
  }
  const hz = n => 440 * 2 ** ((n - 69) / 12);
  function note(n, at, len, { type = 'sine', vol = .3, out = fx, slide = 0, attack = .005 } = {}) {
    const o = ac.createOscillator(), g = ac.createGain(), t = ac.currentTime + at;
    o.type = type; o.frequency.setValueAtTime(hz(n), t);
    if (slide) o.frequency.exponentialRampToValueAtTime(hz(n + slide), t + len * .6);
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol, t + attack);
    g.gain.exponentialRampToValueAtTime(.0008, t + len);
    o.connect(g).connect(out); o.start(t); o.stop(t + len + .05);
  }
  const bell = (n, at, vol = .22, out = fx) => { note(n, at, .9, { vol, out }); note(n + 12, at, .35, { vol: vol * .35, out }); note(n + 28, at, .12, { vol: vol * .15, out }); };
  const cues = {
    move: x => note(76 + (x || 0), 0, .09, { vol: .16, slide: 5 }),
    ok: () => { bell(79, 0); bell(86, .07); },
    back: () => { note(74, 0, .12, { vol: .2, slide: -7 }); note(67, .06, .16, { vol: .16, slide: -5 }); },
    page: () => { note(60, 0, .2, { vol: .2, slide: 14 }); },
    swap: () => [67, 74, 79].forEach((n, i) => bell(n, i * .06, .16)),
    fav: () => { bell(84, 0, .18); bell(91, .09, .18); },
    err: () => { note(55, 0, .18, { type: 'triangle', vol: .3 }); note(51, .14, .28, { type: 'triangle', vol: .3 }); },
    launch: () => [67, 71, 74, 79, 83, 86].forEach((n, i) => bell(n, i * .075, .2)),
    note: () => { bell(88, 0, .2); bell(95, .1, .2); },
    ring: () => [79, 84, 88, 84, 79, 84, 88].forEach((n, i) => bell(n, i * .13, .24)),
    boot: () => { note(100, .1, .72, { vol: .05, slide: -34 }); [55, 62, 67, 71, 78].forEach((n, i) => { bell(n + 12, .86 + i * .09, .16); note(n, .9, 2.2, { type: 'triangle', vol: .06, attack: .3 }); }); },
  };
  function play(name, arg) { if (!opts.sound) return; init(); ac.resume(); cues[name](arg); }
  // The built-in music: a slow four-chord loop with a wandering marimba line on top
  const chords = [[53, 60, 64, 69, 72], [52, 59, 62, 67, 71], [50, 57, 60, 65, 69], [55, 62, 65, 69, 74]];
  function tick() {
    const c = chords[bar++ % 4];
    c.slice(0, 4).forEach(n => note(n, .05, 4.6, { type: 'triangle', vol: .045, out: mus, attack: 1.3 }));
    note(c[0] - 12, .05, 3.5, { vol: .12, out: mus, attack: .05 });
    for (let s = 0; s < 8; s++) if (Math.random() < .5) bell(c[1 + Math.floor(Math.random() * 4)] + 12, .05 + s * .5, .05 + Math.random() * .04, mus);
  }
  function builtIn(go) {
    if (!go && !ac) return;
    init(); if (go) ac.resume();
    mus.gain.cancelScheduledValues(ac.currentTime); mus.gain.setTargetAtTime(go ? .55 : 0, ac.currentTime, go ? .8 : .15);
    if (go && !timer) { tick(); timer = setInterval(tick, 4000); }
    if (!go) { clearInterval(timer); timer = 0; }
  }
  // The background music: Winii's own and the user's files. One loops, or everything that's checked plays in order or shuffled
  const OWN = 'winii', OWN_LONG = 128; // Winii's music never ends by itself, so in a list it gets about two minutes
  let songs = [], off = [], mode = 'one', one = null, now = null, el = null, turn = 0, queue = [], past = [], onSong = null, paused = false, from = 0, began = 0, clock = 0, since = 0; const bad = new Set();
  const playable = () => songs.filter(s => !bad.has(s.file) && !off.includes(s.file)), wanted = () => wantMusic && opts.music && !hushed && !paused;
  function music(on) { wantMusic = on; sync(); }
  function sync() {
    const go = wanted(); if (go && !now && playable().length) return begin(follow(null));
    const own = go && now?.file === OWN; if (own && !since) since = performance.now(); if (!own && since) { clock += (performance.now() - since) / 1000; since = 0; } builtIn(!!own);
    if (go && track && !src) source();
    if (mc) go && track ? mc.resume() : mc.suspend();
    if (el) go ? el.play().catch(() => { }) : el.pause();
  }
  function source() { const song = now; src = mc.createBufferSource(); src.buffer = track; src.loop = mode === 'one'; src.connect(mc.destination); src.onended = () => begin(follow(song.file)); began = mc.currentTime; src.start(0, from); }
  function unsource() { if (src) { src.onended = null; src.stop(); src = null; } }
  const long = () => now?.file === OWN ? OWN_LONG : track?.duration || (isFinite(el?.duration) ? el.duration : 0);
  const place = () => now?.file === OWN ? (clock + (since ? (performance.now() - since) / 1000 : 0)) % OWN_LONG : track ? (src ? (from + mc.currentTime - began) % track.duration : from) : el?.currentTime || 0;
  function seek(at) {
    if (!long()) return; at = Math.max(0, Math.min(long() - .5, at));
    if (now.file === OWN) { clock = at; if (since) since = performance.now(); bar = Math.floor(at / 4); } else if (track) { unsource(); from = at; sync(); } else if (el) el.currentTime = at;
  }
  setInterval(() => { if (since && clock + (performance.now() - since) / 1000 >= OWN_LONG && mode !== 'one' && playable().length > 1) begin(follow(OWN)); }, 500);
  // The nearest one before or after that's checked
  function beside(file, d) { const l = playable(), i = songs.findIndex(s => s.file === file), n = songs.length; for (let k = 1; k <= n; k++) { const s = songs[(((i < 0 && d < 0 ? 0 : i) + d * k) % n + n) % n]; if (l.includes(s)) return s; } return null; }
  function follow(last) {
    const l = playable(); if (!l.length) return null; if (mode === 'one') return l.find(s => s.file === one) || l[0]; if (mode === 'order') return beside(last, 1);
    queue = queue.filter(f => l.some(s => s.file === f)); if (!queue.length) { queue = l.map(s => s.file); for (let i = queue.length - 1; i > 0; i--) { const k = Math.floor(Math.random() * (i + 1)); [queue[i], queue[k]] = [queue[k], queue[i]]; } if (l.length > 1 && queue[0] === last) queue.push(queue.shift()); }
    const f = queue.shift(); return l.find(s => s.file === f);
  }
  function quiet() { turn++; unsource(); track = null; from = 0; if (el) { el.onended = el.onerror = null; el.pause(); URL.revokeObjectURL(el.src); el = null; } if (now?.file === OWN) builtIn(false); clock = since = 0; now = null; }
  async function begin(song, back) {
    if (now && !back && song && song.file !== now.file) { past.push(now.file); past = past.slice(-60); }
    quiet(); const mine = turn; if (!song) { sync(); return onSong?.(); } now = song; if (song.file === OWN) { bar = 0; sync(); return onSong?.(); } onSong?.();
    try {
      const file = await (await fetch(song.url)).blob(); if (mine !== turn) return;
      if (mode === 'one' && file.size < 25e6) { mc ||= new AudioContext(); const buf = await mc.decodeAudioData(await file.arrayBuffer()); if (mine !== turn) return; track = buf; }
      else { el = new Audio(URL.createObjectURL(file)); el.loop = mode === 'one'; el.onended = () => begin(follow(song.file)); el.onerror = () => failed(song); }
      sync();
    } catch { if (mine === turn) failed(song); }
  }
  function failed(song) { bad.add(song.file); trackError?.(song.file); begin(follow(song.file), true); }
  function load(list, how, which, skip) {
    const key = JSON.stringify([list, how, which, skip]); if (key === load.key) return; load.key = key; const was = now; songs = list; mode = how; one = which; off = skip;
    if (!was) return sync(); const still = songs.find(s => s.file === was.file && s.url === was.url);
    if (!still || !playable().includes(still) || mode === 'one' && follow(null) !== still) return begin(follow(was.file)); now = still; if (el) el.loop = mode === 'one'; if (src) { from = place(); began = mc.currentTime; src.loop = mode === 'one'; } sync();
  }
  function jump(file) { const s = songs.find(s => s.file === file); if (!s) return; paused = false; bad.delete(file); queue = queue.filter(f => f !== file); if (now?.file === file) sync(); else begin(s); }
  // Back starts the song over, or goes to the one before when it has only just begun
  function skip(d) {
    if (!now) return; paused = false; let to = null, back = false;
    if (d < 0 && place() > 3) { seek(0); return sync(); }
    if (d < 0 && mode === 'shuffle') { back = true; while (past.length && !to) { const f = past.pop(); to = playable().find(s => s.file === f && f !== now.file); } } else to = mode === 'one' || d < 0 ? beside(now.file, d) : follow(now.file);
    if (!to || to.file === now.file) { seek(0); return sync(); }
    if (mode === 'one') one = to.file; begin(to, back);
  }
  function pause(on) { paused = on; sync(); }
  function hush(on) { if (hushed === on) return; hushed = on; sync(); } // while Spotify plays
  return { play, music, songs: load, jump, skip, seek, place, long, pause, OWN, ready() { if (!now) begin(follow(null)); }, now: () => now?.file || null, paused: () => paused || !opts.music, hushed: () => hushed, onSong(f) { onSong = f; }, el: () => el, hush, state: () => ({ builtIn: !!timer, level: mus?.gain.value || 0, own: (!!src && mc.state === 'running') || (!!el && !el.paused) }), onTrackError(f) { trackError = f; }, set(o) { Object.assign(opts, o); sync(); } };
})();
