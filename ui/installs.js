// Installing emulators and PC versions, what their GitHub pages say, and adding ones Winii doesn't have. Uses the helpers in app.js.
let INST = []; // what's installing now: { key, name, percent }
const installKey = (name, repo) => repo || name, installOf = key => INST.find(i => i.key === key);
const installWords = i => i ? (i.percent ? `Installing ${i.percent}%` : 'Installing…') : null;
function installButton(k, name, repo, title = '', label = 'Install') {
  const key = installKey(name, repo), b = item(k, installWords(installOf(key)) || label, () => { if (installOf(key)) return toast(`${name} is installing`); Sound.play('ok'); send('installProgram', { name, repo: repo || '', title }); }, 'go');
  b.dataset.install = key; b.dataset.label = label; return b;
}
function installsMessage(l) { INST = l; document.querySelectorAll('[data-install]').forEach(b => { b.textContent = installWords(installOf(b.dataset.install)) || b.dataset.label; }); }
function installedMessage(m) { if (layers.at(-1)?.info) drawLayer(); if (m.emulator) romStep(m.name, m.exe); }

// ---------- its ROM folder, right after installing ----------
function romStep(name, exe) {
  if (S.systems.some(s => s.exe.toLowerCase() === exe.toLowerCase())) return; const l = PRESETS.filter(p => p[0].startsWith(name + ':')), go = p => { Sound.play('ok'); back(); send('setUpEmulator', { system: { id: '', name: p[3], exe, args: p[2], exts: p[1], folder: '' } }); };
  if (!l.length) { openSystem(); Object.assign(draft, { exe, name }); drawLayer(); return; }
  if (l.length > 1) return sheet(`Set up ${name}. Which console's games do you have?`, () => [...l.map((p, i) => item('rom-' + i, p[3] || p[0], () => go(p))), item('rom-no', 'Not now', back)], 'rom-0');
  push(() => h('section', { className: 'panel small' }, h('div', { className: 'scroll' }, h('h2', {}, `Where are your ${l[0][3]} games?`), h('p', { className: 'note' }, `Choose their folder and they'll show up in Winii. You can also do this later in Manage Emulators.`),
    h('div', { className: 'row' }, item('rom-0', 'Choose ROM folder', () => go(l[0]), 'go'), item('rom-no', 'Not now', back)))), 'rom-0');
}

// ---------- adding ones Winii doesn't have ----------
function addEmu() {
  sheet('Add an emulator', () => [item('ae-pc', 'One on this PC', () => { back(); send('addEmulator'); }), item('ae-gh', 'From a GitHub link', () => { back(); openShopLink(); })], 'ae-pc');
}
function openShopLink() {
  let link = ''; const go = () => { if (!link.trim()) return toast('Paste a link first', true); Sound.play('ok'); toast('Checking it…'); send('addShopEmulator', { link }); };
  push(() => h('section', { className: 'panel small' }, h('div', { className: 'scroll' }, h('h2', {}, 'Add from GitHub'), h('p', { className: 'note' }, 'Paste the link to an emulator\'s GitHub page. It joins the shop\'s emulators, where you can install it and get its updates. Only add ones you trust.'),
    h('label', { className: 'field' }, 'Link', h('span', { className: 'item box', data: { f: '', k: 'gh-link' } }, h('input', { value: link, placeholder: 'https://github.com/…', spellcheck: false, oninput: e => link = e.target.value }))), h('div', { className: 'row' }, item('gh-add', 'Add', go, 'go'), item('gh-no', 'Cancel', back)))), 'gh-link');
  Object.assign(layers.at(-1), { enter: go, shopLink: true });
}
function shopAddedMessage(m) { if (layers.at(-1)?.shopLink) back(); openInfo({ name: m.name, repo: m.repo }); }

// ---------- its page ----------
let INFO = null, infoTimer = 0;
/// what: { name, repo, game (for a PC version), early, consoles }
function openInfo(what) {
  INFO = { ...what, page: null, error: null }; const mine = INFO; Sound.play('ok');
  push(() => {
    const p = mine.page, have = mine.game ? progList().find(x => x.kind === 'port' && x.repo === mine.repo) : emuFor(mine.name), own = (EMUS || []).find(e => e.name === mine.name)?.own;
    return h('section', { className: 'panel ghpanel' }, h('div', { className: 'scroll' }, h('h2', {}, mine.name), p?.about ? h('p', { className: 'ghabout' }, p.about) : null,
      h('p', { className: 'note' }, [mine.game ? `A fan-made PC version of ${mine.game}. It needs your own copy of the game.` : (mine.consoles || emuConsoles(mine.name)).join(', '), mine.early ? 'It\'s an early version, so it may not run well yet.' : ''].filter(Boolean).join(' ')),
      p?.tag ? h('p', { className: 'note' }, `Newest version: ${p.version}${p.when ? `, from ${new Date(p.when).toLocaleDateString([], { month: 'long', day: 'numeric', year: 'numeric' })}` : ''}`) : null,
      h('div', { className: 'row' }, needsUpdate(have) ? progUpdate(have, 'in-go') : have ? grayItem('in-go', 'Installed', `You already have ${mine.name}`) : installButton('in-go', mine.name, mine.repo, mine.game || ''), have && !mine.game ? item('in-open', 'Open', () => { Sound.play('ok'); send('openProgram', { id: have.id }); }) : null,
        !mine.repo ? item('in-site', 'Open its website', () => { Sound.play('ok'); send('retro', { op: 'get', name: mine.name }); }) : null, own ? item('in-off', 'Take off the list', () => { Sound.play('ok'); send('removeShopEmulator', { repo: mine.repo }); back(); toast(`${mine.name} is off the shop's list`); }) : null),
      !mine.repo ? h('p', { className: 'note' }, `${mine.name}'s makers don't share it on GitHub, so there's no GitHub page to show.`) : mine.error && !p ? h('p', { className: 'note' }, mine.error) : !p ? h('p', { className: 'swait' }, 'Getting its GitHub page…')
        : [p.notes ? h('details', { className: 'ghnotes', open: false }, h('summary', { className: 'item', tabIndex: -1, data: { f: '', k: 'in-notes' } }, `What's new in ${p.version}`), h('div', { className: 'gh' }, cleanHtml(p.notes, mine.repo, 'n'))) : null, p.readme ? h('div', { className: 'gh' }, cleanHtml(p.readme, mine.repo, 'r')) : h('p', { className: 'note' }, 'Its GitHub page has no description.')]));
  }, 'in-go');
  Object.assign(layers.at(-1), { info: mine, close: () => { clearInterval(infoTimer); INFO = null; } });
  // Asks again now and then, so the page changes when GitHub's does
  if (mine.repo) { const ask = () => { if (active || !mine.page) send('github', { repo: mine.repo }); }; ask(); clearInterval(infoTimer); infoTimer = setInterval(ask, 60000); }
}
function githubMessage(m) {
  if (!INFO || INFO.repo !== m.repo) return; if (m.error) { INFO.error = m.error; if (INFO.page) return; } else { if (JSON.stringify(m.page) === JSON.stringify(INFO.page)) return; INFO.page = m.page; }
  const l = layers.at(-1); if (l?.info !== INFO) return; const open = document.querySelector('.ghnotes')?.open; l.focus = document.querySelector('#overlay .focus')?.dataset.k || 'in-go'; const s = $('#overlay .scroll'), at = s?.scrollTop || 0; drawLayer(); const d = document.querySelector('.ghnotes'); if (d && open) d.open = true; if (at) $('#overlay .scroll').scrollTop = at;
}

// A page from the internet is never put in as it is. This builds a new one out of plain text, pictures and links only
const GHTAGS = new Set('h1 h2 h3 h4 h5 h6 p br hr ul ol li strong b em i s del ins code pre blockquote table thead tbody tfoot tr th td sub sup kbd div span details summary dl dt dd center small samp var q abbr mark figure figcaption u'.split(' '));
function cleanHtml(html, repo, id) {
  const from = new DOMParser().parseFromString(html, 'text/html').body, home = 'https://github.com/'; let n = 0;
  const address = u => { try { const to = new URL(u, `${home}${repo}/`); return to.protocol === 'https:' || to.protocol === 'http:' ? to : null; } catch { return null; } };
  const size = v => /^\d{1,4}(px)?$/.test(v || '') ? Math.min(2000, parseInt(v)) + 'px' : /^\d{1,3}%$/.test(v || '') ? v : null;
  const kids = (e, into) => { for (const c of e.childNodes) { const x = one(c); if (x) into.append(x); } return into; };
  function one(c) {
    if (c.nodeType === 3) return c.data; if (c.nodeType !== 1) return null; const tag = c.localName;
    if (tag === 'img') { const u = address(c.getAttribute('src')); if (!u || u.protocol !== 'https:' || !(u.hostname === 'github.com' || u.hostname.endsWith('.githubusercontent.com') || u.hostname.endsWith('.githubassets.com'))) return c.getAttribute('alt') || null; const i = h('img', { alt: c.getAttribute('alt') || '', referrerPolicy: 'no-referrer', draggable: false, loading: 'lazy' }); const w = size(c.getAttribute('width')), t = size(c.getAttribute('height')); if (w) i.style.width = w; if (t && !w) i.style.height = t; i.onerror = () => i.replaceWith(i.alt); i.src = u.href; return i; }
    if (tag === 'picture' || tag === 'article' || tag === 'markdown-accessiblity-table' || tag === 'section') return kids(c, h(tag === 'picture' ? 'span' : 'div'));
    if (tag === 'g-emoji') return c.textContent; if (tag === 'input') return c.type === 'checkbox' ? (c.hasAttribute('checked') ? '☑ ' : '☐ ') : null;
    if (tag === 'a') {
      const to = c.getAttribute('href') || ''; if (!c.textContent.trim() && !c.querySelector('img')) return null; if (!to) return kids(c, h('span'));
      const a = kids(c, h('a', { className: 'ghl', data: { f: '', k: `${id}l-${n++}` } })); if (to.startsWith('#')) a.onclick = e => { e.stopPropagation(); const t = [...document.querySelectorAll('#overlay [data-at]')].find(x => x.dataset.at === decodeURIComponent(to.slice(1)).toLowerCase()); t?.scrollIntoView({ block: 'start' }); };
      else { const u = address(to); if (!u) return kids(c, h('span')); a.title = u.href; a.onclick = e => { e.stopPropagation(); Sound.play('ok'); send('openLink', { url: u.href }); }; } return a;
    }
    if (!GHTAGS.has(tag)) return null;
    const e = h(tag); if (tag === 'summary' && c.textContent.trim()) { e.tabIndex = -1; e.dataset.f = ''; e.dataset.k = `${id}s-${n++}`; }
    if (tag === 'details' && c.hasAttribute('open')) e.open = true; const al = c.getAttribute('align'); if (/^(left|right|center)$/.test(al || '')) e.style.textAlign = al;
    for (const k of ['colspan', 'rowspan', 'start']) if (/^\d{1,3}$/.test(c.getAttribute(k) || '')) e.setAttribute(k, c.getAttribute(k));
    const keep = [...c.classList].filter(x => /^(pl-[a-z0-9]{1,4}|markdown-alert(-[a-z]+)?|markdown-heading|task-list-item|contains-task-list)$/.test(x)); if (keep.length) e.className = keep.join(' ');
    const at = c.id || (c.classList.contains('markdown-heading') && c.querySelector('a[id]')?.id); if (at) e.dataset.at = at.replace(/^user-content-/, '').toLowerCase(); return kids(c, e);
  }
  return kids(from, h('div'));
}
