// Videos in the gallery and Chatii, played by VLC's engine. VLC puts each picture in memory it shares with this page, and this draws it with the buttons and captions on top.
const VLC_ON = new Map(), VP = { play: 'M7.500 5v14l11.500-7z', pause: 'M8.500 5.500v13M15.500 5.500v13', loud: 'M4 9.500v5h3.500l4.500 4v-13l-4.500 4zM15.500 9a4.200 4.200 0 0 1 0 6M18 6.500a7.800 7.800 0 0 1 0 11', mute: 'M4 9.500v5h3.500l4.500 4v-13l-4.500 4zM16 9.500l5 5M21 9.500l-5 5', full: 'M4.500 9V4.500H9M15 4.500h4.500V9M19.500 15v4.500H15M9 19.500H4.500V15' };
const vpTime = s => { s = Math.max(0, Math.floor(s)); const m = Math.floor(s / 60); return (m > 59 ? `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}` : m) + ':' + String(s % 60).padStart(2, '0'); };
const VP_SEEN = `attribute vec2 a;varying vec2 p;void main(){p=vec2(a.x*.5+.5,.5-a.y*.5);gl_Position=vec4(a,0.,1.);}`, VP_COLOR = `precision highp float;varying vec2 p;uniform sampler2D Y,U,V;uniform int how,light;
vec3 pq(vec3 v){vec3 x=pow(max(v,0.),vec3(1./78.84375));return pow(max(x-.8359375,0.)/(18.8515625-18.6875*x),vec3(1./.1593017578125))*24.63;}
float hl(float v){return v<=.5?v*v/3.:(exp((v-.55991073)/.17883277)+.28466892)/12.;}
vec3 soft(vec3 c){float m=max(c.r,max(c.g,c.b));if(m<=.7)return c;return c*((.7+.3*(1.-exp((.7-m)/.3)))/m);}
void main(){float y=(texture2D(Y,p).r*255.-16.)/219.;vec2 c=(vec2(texture2D(U,p).r,texture2D(V,p).r)*255.-128.)/224.;
vec3 k=how==2?vec3(1.402,.344136,.714136):how==3?vec3(1.4746,.164553,.571353):vec3(1.5748,.187324,.468124);float b=how==2?1.772:how==3?1.8814:1.8556;
vec3 o=vec3(y+k.x*c.y,y-k.y*c.x-k.z*c.y,y+b*c.x);
if(light>0){vec3 l;if(light==1)l=pq(o);else{l=vec3(hl(o.r),hl(o.g),hl(o.b));l*=pow(max(dot(l,vec3(.2627,.678,.0593)),1e-6),.2)*2.463;}
l=mat3(1.6605,-.1246,-.0182,-.5876,1.1329,-.1006,-.0728,-.0083,1.1187)*l;o=pow(soft(max(l,0.)),vec3(1./2.2));}
gl_FragColor=vec4(o,1.);}`;

// Draws a picture made of brightness and two colors, which is how videos keep them
function vpScreen(canvas) {
  const g = canvas.getContext('webgl2', { alpha: false, antialias: false, depth: false, powerPreference: 'low-power' }); if (!g) return null;
  const make = (kind, text) => { const s = g.createShader(kind); g.shaderSource(s, text); g.compileShader(s); return s; }, prog = g.createProgram(); g.attachShader(prog, make(g.VERTEX_SHADER, VP_SEEN)); g.attachShader(prog, make(g.FRAGMENT_SHADER, VP_COLOR)); g.linkProgram(prog); if (!g.getProgramParameter(prog, g.LINK_STATUS)) return null; g.useProgram(prog);
  g.bindBuffer(g.ARRAY_BUFFER, g.createBuffer()); g.bufferData(g.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), g.STATIC_DRAW); const a = g.getAttribLocation(prog, 'a'); g.enableVertexAttribArray(a); g.vertexAttribPointer(a, 2, g.FLOAT, false, 0, 0); g.pixelStorei(g.UNPACK_ALIGNMENT, 1);
  const at = n => g.getUniformLocation(prog, n), tex = ['Y', 'U', 'V'].map((n, i) => { const t = g.createTexture(); g.activeTexture(g.TEXTURE0 + i); g.bindTexture(g.TEXTURE_2D, t); for (const k of [g.TEXTURE_MIN_FILTER, g.TEXTURE_MAG_FILTER]) g.texParameteri(g.TEXTURE_2D, k, g.LINEAR); for (const k of [g.TEXTURE_WRAP_S, g.TEXTURE_WRAP_T]) g.texParameteri(g.TEXTURE_2D, k, g.CLAMP_TO_EDGE); g.uniform1i(at(n), i); return t; }); let was = '';
  return (data, from, w, h_, row, tall, x, y, matrix, light) => {
    if (g.isContextLost()) return; const size = [w, h_, row].join(), parts = [[w, h_, row, y * row + x], ...[1, 5 / 4].map(k => [w / 2, h_ / 2, row / 2, row * tall * k + y / 2 * row / 2 + x / 2])], fresh = size !== was; was = size;
    parts.forEach(([a, b, r, off], i) => { g.activeTexture(g.TEXTURE0 + i); g.pixelStorei(g.UNPACK_ROW_LENGTH, r); const bytes = data.subarray(from + off, from + off + r * (b - 1) + a); if (fresh) g.texImage2D(g.TEXTURE_2D, 0, g.R8, a, b, 0, g.RED, g.UNSIGNED_BYTE, bytes); else g.texSubImage2D(g.TEXTURE_2D, 0, 0, 0, a, b, g.RED, g.UNSIGNED_BYTE, bytes); });
    g.viewport(0, 0, canvas.width, canvas.height); g.uniform1i(at('how'), matrix); g.uniform1i(at('light'), light); g.drawArrays(g.TRIANGLE_STRIP, 0, 4);
  };
}

/** A video with its buttons. `from` is {photo: file} or {chatii: message}. It starts by itself, and has to be told when it's done with. */
function vlcPlayer(from) {
  const id = [...crypto.getRandomValues(new Uint8Array(16))].map(b => b.toString(16).padStart(2, '0')).join(''), tell = (op, more = {}) => send('vlc', { op, id, ...more }), SPEEDS = [1, 1.25, 1.5, 2, .5, .75];
  let head = null, bytes = null, buffer = null, paint = null, seen = -1, gone = false, state = 0, time = 0, timeAt = 0, want = null, wantAt = 0, holding = false, loud = 100, muted = false, speed = 1, lastPaused = null, lastCue = null, clicks = 0;
  const canvas = h('canvas', { width: 16, height: 9 }), cue = h('p', { className: 'vcue', hidden: true }), now = h('span', { className: 'vtime' }, '0:00'), all = h('span', { className: 'vtime' }, '0:00');
  const btn = (k, label, icon, go) => { const b = item(k, '', e => { e.stopPropagation(); go(); }, 'vbtn'); b.title = b.ariaLabel = label; b.replaceChildren(svg(VP[icon], icon === 'play')); return b; }, look = (b, label, icon) => { if (b.title === label) return; b.title = b.ariaLabel = label; b.replaceChildren(svg(VP[icon], icon === 'play')); };
  const long = () => head ? head[8] / 1000 : 0, place = () => want ?? (state === 1 ? Math.min(long() || 1e9, time + Math.min(.6, (performance.now() - timeAt) / 1000 * speed)) : time);
  const seek = to => { want = Math.max(0, Math.min(long(), to)); wantAt = performance.now(); tell('seek', { to: want }); }, sound = () => { tell('volume', { loud, muted }); look(mute, muted || !loud ? 'Unmute' : 'Mute', muted || !loud ? 'mute' : 'loud'); vol.value = muted ? 0 : loud; };
  const play = btn('vp-play', 'Pause', 'pause', () => el.paused ? el.play() : el.pause()), mute = btn('vp-mute', 'Mute', 'loud', () => { if (!loud) { loud = 100; muted = false; } else muted = !muted; sound(); });
  const range = (k, label, max, step, go) => { const r = h('input', { type: 'range', min: 0, max, step, value: 0, ariaLabel: label, oninput: () => go(+r.value) }); return [r, h('span', { className: 'item box ' + k, data: { f: '', k, step: k === 'vp-seek' ? 5 : 5 } }, r)]; };
  const [bar, barBox] = range('vp-seek', 'Place in the video', 1, .01, v => seek(v)), [vol, volBox] = range('vp-vol', 'Volume', 100, 1, v => { loud = v; muted = false; sound(); }); vol.value = 100;
  bar.addEventListener('pointerdown', () => holding = true); bar.addEventListener('pointerup', () => holding = false); bar.addEventListener('pointercancel', () => holding = false);
  bar.addEventListener('keydown', e => { if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') { e.preventDefault(); e.stopPropagation(); wakeViewer(); seek(place() + (e.key === 'ArrowRight' ? 5 : -5)); } });
  const fast = item('vp-speed', '1×', e => { e.stopPropagation(); speed = SPEEDS[(SPEEDS.indexOf(speed) + 1) % SPEEDS.length]; fast.firstChild.data = speed + '×'; tell('rate', { speed }); }, 'vbtn'); fast.title = fast.ariaLabel = 'Speed';
  const full = btn('vp-full', 'Full screen', 'full', () => document.fullscreenElement ? document.exitFullscreen() : el.requestFullscreen().catch(() => {}));
  const el = h('div', { className: 'vplay' }, canvas, cue, h('div', { className: 'vctl' }, play, now, barBox, all, mute, volBox, fast, full));
  el.addEventListener('fullscreenchange', () => { if (!gone) setFocus(full); });
  // One click pauses and two go full screen
  el.addEventListener('click', e => { if (e.target.closest('.vctl')) return; clearTimeout(clicks); clicks = setTimeout(() => el.paused ? el.play() : el.pause(), 220); }); el.addEventListener('dblclick', e => { if (e.target.closest('.vctl')) return; clearTimeout(clicks); full.click(); });
  const draw = () => {
    if (!head || head[1] < 0) return false; const slot = head[2] = head[1], [w, h_, row] = [head[3], head[4], head[5]], W = Math.max(2, Math.round(h_ * head[9] / head[10])); if (canvas.width !== W || canvas.height !== h_) { canvas.width = W; canvas.height = h_; }
    paint ||= vpScreen(canvas); if (!paint) return false; paint(bytes, slot * head[13], w, h_, row, head[14], head[15], head[16], head[11], head[12]); return true;
  };
  const tick = () => {
    if (gone) return; requestAnimationFrame(tick); if (!head) return;
    if (head[6] !== state) { state = head[6]; timeAt = performance.now(); if (state === 3) going = false; if (state === 4 || (state === 3 && !head[0] && !head[8])) { toast('Winii can\'t open this video', true); } }
    const t = head[7] / 1000; if (t !== time) { time = t; timeAt = performance.now(); } if (want !== null && !holding && (performance.now() - wantAt > 1500 || (performance.now() - wantAt > 120 && Math.abs(time - want) < 1))) want = null;
    if (head[0] !== seen) { seen = head[0]; draw(); }
    const at = place(), L = long(); if (+bar.max !== Math.max(.01, L)) { bar.max = Math.max(.01, L); all.textContent = vpTime(L); } if (!holding) bar.value = at; const say = vpTime(at); if (now.textContent !== say) now.textContent = say;
    if (el.paused !== lastPaused) { lastPaused = el.paused; look(play, lastPaused ? 'Play' : 'Pause', lastPaused ? 'play' : 'pause'); el.classList.toggle('paused', lastPaused); }
    const text = el.cuesOn ? el.cues.filter(c => c.s <= at && at < c.e).map(c => c.t).join('\n') : ''; if (text !== lastCue) { lastCue = text; cue.textContent = text; cue.hidden = !text; }
  };
  let going = true;
  Object.defineProperties(el, { paused: { get: () => !going || state === 3 || state === 4 }, currentTime: { get: place, set: seek }, duration: { get: long }, muted: { get: () => muted } });
  Object.assign(el, {
    cues: [], cuesOn: false, play() { going = true; if (state === 3) { time = 0; want = null; } tell('play'); }, pause() { going = false; tell('pause'); },
    got(b) { if (gone) return void host.releaseBuffer(b); buffer = b; head = new Int32Array(b, 0, 64); bytes = new Uint8Array(b, 256); if (!going) tell('pause'); sound(); },
    failed(text) { gone = true; VLC_ON.delete(id); toast(text, true); },
    // The picture that's showing, as a JPEG
    snap() { if (!draw()) return null; const c = h('canvas', { width: canvas.width, height: canvas.height }); c.getContext('2d').drawImage(canvas, 0, 0); return c.toDataURL('image/jpeg', .93).split(',')[1]; },
    // Pages under a menu lose their buttons, so they're put back when this one is on top again
    wake() { for (const b of el.querySelectorAll('.item')) { b.dataset.f = ''; b.classList.remove('focus'); } return el; },
    end() { if (gone) return; gone = true; VLC_ON.delete(id); if (document.fullscreenElement === el) document.exitFullscreen(); tell('close'); head = bytes = null; if (buffer) host.releaseBuffer(buffer); buffer = null; canvas.getContext('webgl2')?.getExtension('WEBGL_lose_context')?.loseContext(); }
  });
  VLC_ON.set(id, el); tell('open', from); requestAnimationFrame(tick); return el;
}
host?.addEventListener('sharedbufferreceived', e => { const p = VLC_ON.get(e.additionalData.id); if (p) p.got(e.getBuffer()); else host.releaseBuffer(e.getBuffer()); });
