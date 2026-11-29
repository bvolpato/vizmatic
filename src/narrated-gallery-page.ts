/** The page of `vizmatic narrated gallery`: one file with its style and its script, and no request to a network. */

export interface GalleryFinding {
    severity: string
    code: string
    message: string
    time?: number
}

export interface GalleryFilm {
    id: string
    title: string
    description: string
    category: string
    /** The folder of the film, as the person named it. */
    folder: string
    /** Seconds. 0 when nothing says how long the film is. */
    length: number
    /** The address of the movie from the page. Without one, the film was not built. */
    movie?: string
    draft: boolean
    poster?: string
    /** Such as 1920 x 1080. */
    picture?: string
    bytes?: number
    /** Another movie has another name here, so a verdict of an older movie is known. */
    version: string
    chapters: { title: string; time: number }[]
    captions: { from: number; to: number; text: string }[]
    check?: { errors: number; warnings: number; findings: GalleryFinding[] }
    /** Why the last batch did not build it. */
    failed?: string
}

export interface Gallery {
    /** The name under which a browser keeps the verdicts. */
    id: string
    title: string
    films: GalleryFilm[]
}

const escapeHtml = (text: string): string => text.replace(/[&<>"]/g, (sign) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[sign]!)

const STYLE = `
:root{--page:#f6f5f2;--panel:#fff;--ink:#1b1c1f;--dim:#62656d;--rule:#dcdad3;--soft:#ecebe6;--accent:#2f5fd0;--good:#1c7f4b;--bad:#b3362b;--warn:#96650c;color-scheme:light}
@media (prefers-color-scheme:dark){:root{--page:#101114;--panel:#17191d;--ink:#ecebe7;--dim:#9b9fa9;--rule:#2a2d34;--soft:#1f2227;--accent:#8fb0ff;--good:#5fce95;--bad:#ff8478;--warn:#e0b257;color-scheme:dark}}
*{box-sizing:border-box}
html,body{height:100%}
body{margin:0;display:flex;flex-direction:column;background:var(--page);color:var(--ink);font:15px/1.5 -apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,"Helvetica Neue",sans-serif}
button,input,select,textarea{font:inherit;color:inherit}
button{cursor:pointer}
:focus-visible{outline:2px solid var(--accent);outline-offset:2px}
h1,h2,h3,p{margin:0}
.num,kbd,time{font-variant-numeric:tabular-nums}
header{padding:16px 20px 12px;border-bottom:1px solid var(--rule);background:var(--panel)}
.top{display:flex;flex-wrap:wrap;gap:10px 20px;align-items:center}
h1{font-size:20px;line-height:1.25;letter-spacing:-.01em;text-wrap:balance}
.sum{color:var(--dim);flex:1 1 220px}
.tools{display:flex;flex-wrap:wrap;gap:8px}
.tools input,.tools select,.plain{background:var(--page);border:1px solid var(--rule);border-radius:8px;padding:6px 10px;min-height:36px}
.tools input{width:190px}
.plain:hover{border-color:var(--dim)}
.chips{display:flex;flex-wrap:wrap;gap:6px;margin-top:12px}
.chips button{background:none;border:1px solid var(--rule);border-radius:999px;padding:3px 12px;min-height:30px;color:var(--dim)}
.chips button:hover{color:var(--ink);border-color:var(--dim)}
.chips button[aria-pressed=true]{background:var(--ink);border-color:var(--ink);color:var(--page)}
.chips .num{margin-left:6px;opacity:.75}
.notice{margin-top:10px;color:var(--warn)}
.inner .notice{margin:0;padding:10px 14px;border:1px solid var(--bad);border-radius:8px;color:var(--bad)}
main{flex:1;min-height:0;display:grid;grid-template-columns:minmax(300px,380px) minmax(0,1fr)}
.list{list-style:none;margin:0;padding:8px;overflow:auto;border-right:1px solid var(--rule)}
.row{display:grid;grid-template-columns:128px minmax(0,1fr);gap:12px;width:100%;padding:8px;border:0;border-radius:10px;background:none;text-align:left}
.row:hover{background:var(--soft)}
.row[aria-current=true]{background:var(--panel);box-shadow:inset 0 0 0 1px var(--rule)}
.thumb{position:relative;aspect-ratio:16/9;border-radius:6px;overflow:hidden;background:var(--soft)}
.thumb img{width:100%;height:100%;object-fit:cover;display:block}
.thumb time{position:absolute;right:4px;bottom:4px;padding:0 5px;border-radius:4px;background:#0009;color:#fff;font-size:12px}
.row b{display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;font-weight:600;line-height:1.3}
.row .meta,.view .meta{color:var(--dim);font-size:13px}
.marks{display:flex;flex-wrap:wrap;gap:4px 10px;font-size:13px}
.good{color:var(--good)}.bad,.error{color:var(--bad)}.warning,.stale{color:var(--warn)}
.none{padding:24px 12px;color:var(--dim)}
.view{overflow:auto;padding:20px 24px 40px}
.inner{max-width:1180px;margin:0 auto;display:grid;gap:18px}
video,.nomovie{width:100%;aspect-ratio:16/9;max-height:calc(100vh - 360px);min-height:200px;background:#000;border-radius:10px;display:block;object-fit:contain}
.nomovie{display:grid;place-content:center;justify-items:center;gap:6px;padding:24px;background:var(--soft);color:var(--dim);text-align:center}
.nomovie code{color:var(--ink)}
h2{font-size:24px;line-height:1.25;letter-spacing:-.015em;text-wrap:balance}
h3{font-size:14px;font-weight:600;margin-bottom:8px}
.desc{max-width:72ch;margin-top:6px}
.head{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:12px 24px;align-items:start}
.pair{display:flex;flex-wrap:wrap;gap:8px;justify-content:flex-end;max-width:240px}
.pair button{min-width:104px;min-height:40px;border:1px solid var(--rule);border-radius:8px;background:var(--panel)}
.pair button:hover{border-color:var(--dim)}
.pair button:disabled{opacity:.45;cursor:default}
.pair button[aria-pressed=true]{color:var(--panel);border-color:transparent}
.pair button[data-verdict=good][aria-pressed=true]{background:var(--good)}
.pair button[data-verdict=bad][aria-pressed=true]{background:var(--bad)}
.pair button[aria-pressed=true] kbd{border-color:currentColor}
.pair .stale{flex-basis:100%;font-size:13px;text-align:right}
textarea{display:block;width:100%;min-height:62px;resize:vertical;padding:8px 10px;border:1px solid var(--rule);border-radius:8px;background:var(--panel)}
.under{display:flex;justify-content:space-between;gap:12px;margin-top:4px;font-size:13px;color:var(--dim)}
.link{border:0;background:none;padding:0;color:var(--accent);text-decoration:underline;text-underline-offset:2px}
.cols{display:grid;grid-template-columns:repeat(auto-fit,minmax(260px,1fr));gap:20px}
.cols ol,.cols ul{list-style:none;margin:0;padding:0;max-height:340px;overflow:auto}
.jump{display:grid;grid-template-columns:52px minmax(0,1fr);gap:8px;width:100%;padding:5px 8px;border:0;border-radius:6px;background:none;text-align:left}
.jump:hover{background:var(--soft)}
.jump[aria-current=true]{background:var(--soft);box-shadow:inset 2px 0 0 var(--accent)}
.jump time{color:var(--dim)}
.finding code,.nomovie code{font:12.5px/1.4 ui-monospace,SFMono-Regular,Menlo,monospace}
footer{display:flex;flex-wrap:wrap;gap:4px 18px;padding:8px 20px;border-top:1px solid var(--rule);background:var(--panel);color:var(--dim);font-size:13px}
kbd{display:inline-block;min-width:20px;padding:0 5px;border:1px solid var(--rule);border-radius:4px;font:12px/18px ui-monospace,SFMono-Regular,Menlo,monospace;text-align:center}
@media (max-width:860px){
html,body{height:auto}
main{display:block}
.list{border-right:0;border-bottom:1px solid var(--rule);max-height:44vh}
.view{padding:16px}
.head{grid-template-columns:1fr}
.pair{justify-content:flex-start;max-width:none}
.pair .stale{text-align:left}
footer{display:none}
}
`

// The script of the page. It is plain JavaScript in a string, so that the page needs no build.
const SCRIPT = String.raw`
(() => {
  const gallery = JSON.parse(document.getElementById('data').textContent);
  const films = gallery.films, KEY = 'vizmatic-gallery/' + gallery.id;
  const byId = (id) => document.getElementById(id);
  const h = (tag, props, ...children) => {
    const node = document.createElement(tag);
    for (const [name, value] of Object.entries(props || {})) {
      if (value === undefined || value === null || value === false) continue;
      if (name.startsWith('on')) node.addEventListener(name.slice(2), value);
      else if (name === 'class') node.className = value;
      else node.setAttribute(name, value === true ? '' : value);
    }
    node.append(...children.flat().filter((child) => child !== undefined && child !== null && child !== false));
    return node;
  };
  const clock = (seconds) => {
    const whole = Math.max(0, Math.floor(seconds + 1e-6)), hours = Math.floor(whole / 3600);
    return (hours ? hours + ':' + String(Math.floor(whole / 60) % 60).padStart(2, '0') : Math.floor(whole / 60)) + ':' + String(whole % 60).padStart(2, '0');
  };
  const bytes = (count) => (count >= 1048576 ? (count / 1048576).toFixed(1) + ' MB' : Math.ceil(count / 1024) + ' KB');
  const plural = (count, word) => count + ' ' + word + (count === 1 ? '' : 's');

  // What the person decided, in the browser. A browser can refuse it, and the page then keeps it until it closes.
  let kept = {}, stores = true;
  const read = () => { try { return JSON.parse(localStorage.getItem(KEY) || '{}') || {}; } catch { stores = false; return undefined; } };
  kept = read() || {};
  /** Another tab can have the page too, so a save changes one film in what is stored, and nothing else. */
  const save = (film, state) => {
    kept = { ...(read() || kept), [film.id]: state };
    try { localStorage.setItem(KEY, JSON.stringify(kept)); stores = true; } catch { stores = false; }
    byId('notice').hidden = stores;
  };
  const stateOf = (film) => kept[film.id] || {};
  const stale = (film) => { const { verdict, version } = stateOf(film); return Boolean(verdict) && version !== film.version; };

  const FILTERS = [
    ['all', 'All', () => true],
    ['review', 'To review', (film) => film.movie && (!stateOf(film).verdict || stale(film))],
    ['good', 'Good', (film) => stateOf(film).verdict === 'good' && !stale(film)],
    ['bad', 'Bad', (film) => stateOf(film).verdict === 'bad' && !stale(film)],
    ['changed', 'Changed since the verdict', stale],
    ['findings', 'With findings', (film) => film.check && film.check.findings.length > 0],
    ['missing', 'Not built', (film) => !film.movie || film.failed],
  ];
  // The film that is open stays in the list when its verdict takes it out of the filter. The next film is then the next one.
  let filter = 'all', search = '', category = '', current, pinned, video, marks = [];
  const passes = (film) => FILTERS.find(([id]) => id === filter)[2](film)
    && (!category || film.category === category)
    && (!search || [film.title, film.id, film.description, film.category].join(' ').toLowerCase().includes(search));
  const shown = () => films.filter((film) => film === pinned || passes(film));

  const marksOf = (film) => {
    const { verdict, note } = stateOf(film), check = film.check;
    return [
      stale(film) ? h('span', { class: 'stale' }, 'changed') : verdict ? h('span', { class: verdict }, verdict === 'good' ? 'good' : 'bad') : undefined,
      note ? h('span', { class: 'meta' }, 'note') : undefined,
      film.failed ? h('span', { class: 'error' }, 'failed') : undefined,
      check && check.errors ? h('span', { class: 'error' }, plural(check.errors, 'error')) : undefined,
      check && check.warnings ? h('span', { class: 'warning' }, plural(check.warnings, 'warning')) : undefined,
      film.draft && film.movie ? h('span', { class: 'meta' }, 'draft') : undefined,
      film.movie || film.failed ? undefined : h('span', { class: 'meta' }, 'not built'),
    ];
  };
  /** Only the rows and the counts that a verdict or a note changes. A click that is on its way keeps its row. */
  const drawRow = (film) => {
    const row = [...document.querySelectorAll('.row')].find((button) => button.dataset.id === film.id);
    if (row) row.querySelector('.marks').replaceChildren(...marksOf(film).filter(Boolean));
    drawCounts();
  };
  const drawList = () => {
    const list = shown();
    byId('list').replaceChildren(...list.map((film) => h('li', {}, h('button', { class: 'row', type: 'button', 'data-id': film.id, 'aria-current': film === current ? 'true' : undefined, onclick: () => open(film) },
      h('span', { class: 'thumb' }, film.poster ? h('img', { src: film.poster, alt: '', loading: 'lazy', width: 640, height: 360 }) : undefined, film.length ? h('time', {}, clock(film.length)) : undefined),
      h('span', {}, h('b', {}, film.title), film.category ? h('span', { class: 'meta' }, film.category) : undefined, h('span', { class: 'marks' }, marksOf(film)))))));
    if (list.length === 0) byId('list').append(h('li', { class: 'none' }, 'No film here. Choose another filter, or clear the search.'));
    drawCounts();
  };
  const pin = () => { pinned = current && passes(current) ? current : undefined; };
  const choose = (change) => { change(); pin(); drawList(); };
  const chips = FILTERS.map(([id, name, test]) => {
    const count = h('span', { class: 'num' });
    return { id, test, count, button: h('button', { type: 'button', onclick: () => choose(() => { filter = id; }) }, name, count) };
  });
  byId('chips').append(...chips.map(({ button }) => button));
  const drawCounts = () => {
    for (const { id, test, count, button } of chips) {
      const found = films.filter(test).length;
      count.textContent = String(found);
      button.hidden = id !== 'all' && found === 0 && id !== filter;
      button.setAttribute('aria-pressed', String(id === filter));
    }
    const done = films.filter((film) => stateOf(film).verdict && !stale(film)).length;
    byId('sum').textContent = [plural(films.length, 'film'), clock(films.reduce((sum, film) => sum + film.length, 0)) + ' in all', done + ' of ' + films.filter((film) => film.movie).length + ' reviewed'].join(' · ');
  };

  const decide = (verdict) => {
    if (!current || !current.movie) return;
    const state = { ...stateOf(current) };
    if (state.verdict === verdict && !stale(current)) { delete state.verdict; delete state.version; }
    else { state.verdict = verdict; state.version = current.version; }
    save(current, state);
    drawDecision(); drawRow(current);
  };
  const drawDecision = () => {
    const { verdict } = stateOf(current);
    for (const button of document.querySelectorAll('[data-verdict]')) button.setAttribute('aria-pressed', String(button.dataset.verdict === verdict));
    byId('stale').hidden = !stale(current);
  };
  const seek = (time) => { if (video) { video.currentTime = Math.max(0, Math.min(video.duration || Infinity, time)); follow(); } };
  const follow = () => {
    if (!video) return;
    const now = video.currentTime + 0.05;
    for (const group of marks) {
      let active = -1;
      group.forEach(([from], index) => { if (from <= now) active = index; });
      group.forEach(([, button], index) => {
        const is = index === active && !(group.ends && group.ends[index] < now - 0.05);
        if (is === (button.getAttribute('aria-current') === 'true')) return;
        if (!is) { button.removeAttribute('aria-current'); return; }
        button.setAttribute('aria-current', 'true');
        const box = button.parentElement.parentElement;
        box.scrollTop = button.offsetTop - box.offsetTop - box.clientHeight / 2;
      });
    }
  };
  const jumps = (entries, ends) => {
    const buttons = entries.map(([time, text]) => h('button', { class: 'jump', type: 'button', onclick: () => seek(time) }, h('time', {}, clock(time)), h('span', {}, text)));
    const group = entries.map(([time], index) => [time, buttons[index]]);
    group.ends = ends;
    marks.push(group);
    return h('ol', {}, buttons.map((button) => h('li', {}, button)));
  };

  const open = (film, focus) => {
    if (video) { video.pause(); video.removeAttribute('src'); video.load(); }
    current = film; pin(); marks = []; video = undefined;
    const view = byId('view');
    if (!film) { view.replaceChildren(); return; }
    let stage;
    if (film.movie) {
      // The player of a film is made when the film is opened, and its movie is asked for then.
      video = h('video', { src: film.movie, controls: true, playsinline: true, preload: 'metadata', poster: film.poster });
      if (film.captions.length) {
        const stamp = (seconds) => new Date(Math.round(seconds * 1000)).toISOString().slice(11, 23);
        const text = 'WEBVTT\n\n' + film.captions.map((cue) => stamp(cue.from) + ' --> ' + stamp(cue.to) + '\n' + cue.text.replace(/-->/g, '→') + '\n').join('\n');
        video.append(h('track', { kind: 'captions', label: 'Captions', srclang: 'en', src: URL.createObjectURL(new Blob([text], { type: 'text/vtt' })) }));
      }
      // After a click on the player, the keys are those of the page. The tab key still leads into the player.
      video.addEventListener('click', (event) => { if (event.detail > 0) setTimeout(() => event.target.blur()); });
      video.addEventListener('timeupdate', follow);
      video.addEventListener('seeked', follow);
      video.addEventListener('error', () => stage.replaceWith(h('div', { class: 'nomovie' }, 'The browser cannot play this movie. Is it still at this place?', h('code', {}, decodeURI(film.movie)))), { once: true });
      stage = video;
    } else {
      stage = h('div', { class: 'nomovie' }, film.failed ? 'The last build failed: ' + film.failed : 'This film was not built.', h('code', {}, 'vizmatic narrated build ' + film.folder));
    }
    const note = h('textarea', { id: 'note', 'aria-label': 'Note', placeholder: 'What to change, and when', oninput: () => {
      save(film, { ...stateOf(film), note: note.value.trim() ? note.value : undefined });
    }, onchange: () => drawRow(film) });
    note.value = stateOf(film).note || '';
    const check = film.check;
    view.replaceChildren(h('div', { class: 'inner' },
      stage,
      film.movie && film.failed ? h('p', { class: 'notice error' }, 'The last build failed: ' + film.failed + '. This is the movie of before.') : undefined,
      h('div', { class: 'head' },
        h('div', {}, h('h2', {}, film.title),
          h('p', { class: 'meta' }, [film.category, film.length ? clock(film.length) : '', film.picture, film.bytes ? bytes(film.bytes) : '', film.draft && film.movie ? 'draft' : '', film.folder].filter(Boolean).join(' · ')),
          film.description ? h('p', { class: 'desc' }, film.description) : undefined),
        h('div', { class: 'pair', role: 'group', 'aria-label': 'Verdict' },
          h('button', { type: 'button', 'data-verdict': 'good', disabled: !film.movie, onclick: () => decide('good') }, h('kbd', {}, 'g'), ' Good'),
          h('button', { type: 'button', 'data-verdict': 'bad', disabled: !film.movie, onclick: () => decide('bad') }, h('kbd', {}, 'b'), ' Bad'),
          h('span', { class: 'stale', id: 'stale', hidden: true }, 'The movie changed after this verdict.'))),
      h('div', {}, note, h('div', { class: 'under' }, h('span', {}, 'The verdict and the note stay in this browser.'), film.movie ? h('button', { class: 'link', type: 'button', onclick: stampNote }, 'Add the time') : undefined)),
      h('div', { class: 'cols' },
        film.chapters.length ? h('section', {}, h('h3', {}, 'Chapters'), jumps(film.chapters.map((chapter) => [chapter.time, chapter.title]))) : undefined,
        film.captions.length ? h('section', {}, h('h3', {}, 'Captions'), jumps(film.captions.map((cue) => [cue.from, cue.text.replace(/\s+/g, ' ')]), film.captions.map((cue) => cue.to))) : undefined,
        h('section', {}, h('h3', {}, 'Check'), !check ? h('p', { class: 'meta' }, 'No check is on record.')
          : check.findings.length === 0 ? h('p', { class: 'good' }, 'No finding.')
          : h('ul', {}, check.findings.map((found) => h('li', { class: 'finding' }, h('button', { class: 'jump', type: 'button', onclick: () => seek(found.time || 0) }, h('time', {}, found.time === undefined ? '' : clock(found.time)), h('span', {}, h('code', { class: found.severity === 'error' ? 'error' : 'warning' }, found.code), ' ' + found.message)))))))));
    view.scrollTop = 0;
    drawDecision(); drawList(); follow();
    const row = [...document.querySelectorAll('.row')].find((button) => button.dataset.id === film.id);
    if (row) { row.scrollIntoView({ block: 'nearest' }); if (focus) row.focus({ preventScroll: true }); }
    try { history.replaceState(null, '', '#' + encodeURIComponent(film.id)); } catch { /* A page without an address has no place to keep it. */ }
  };
  const stampNote = () => {
    const note = byId('note');
    if (!note || !video) return;
    const text = (note.value && !note.value.endsWith('\n') ? note.value + '\n' : note.value) + clock(video.currentTime) + ' ';
    note.value = text;
    note.dispatchEvent(new Event('input'));
    note.focus();
  };
  const step = (by) => {
    const list = shown();
    if (list.length === 0) return;
    const at = list.indexOf(current);
    open(list[at < 0 ? 0 : Math.max(0, Math.min(list.length - 1, at + by))], true);
  };
  const play = () => { if (video) { if (video.paused) video.play().catch(() => {}); else video.pause(); } };

  document.addEventListener('click', (event) => {
    // A click leaves the focus on its button, and the space bar must play the film. A press of a key leaves it there.
    if (event.detail > 0 && document.activeElement && document.activeElement.tagName === 'BUTTON') document.activeElement.blur();
  });
  document.addEventListener('keydown', (event) => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const tag = event.target.tagName, arrow = event.key.startsWith('Arrow');
    // The player has these keys itself when it has the focus.
    if (tag === 'VIDEO' && (event.key === ' ' || arrow)) return;
    if (event.key === 'Escape') { event.target.blur(); return; }
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
    if ((event.key === ' ' || event.key === 'Enter') && tag === 'BUTTON' && !event.target.classList.contains('row')) return;
    const actions = {
      ' ': play, ArrowLeft: () => video && seek(video.currentTime - 5), ArrowRight: () => video && seek(video.currentTime + 5),
      ArrowUp: () => step(-1), ArrowDown: () => step(1), k: () => step(-1), j: () => step(1),
      g: () => decide('good'), b: () => decide('bad'), n: () => byId('note') && byId('note').focus(), t: stampNote,
      c: () => { const track = video && video.textTracks[0]; if (track) track.mode = track.mode === 'showing' ? 'hidden' : 'showing'; },
      f: () => { if (document.fullscreenElement) document.exitFullscreen(); else if (video) video.requestFullscreen().catch(() => {}); },
      '/': () => byId('search').focus(),
    };
    if (!actions[event.key]) return;
    event.preventDefault();
    // A key that is held moves on, and does not decide again and again.
    if (event.repeat && !arrow) return;
    actions[event.key]();
  });
  byId('search').addEventListener('input', (event) => { choose(() => { search = event.target.value.trim().toLowerCase(); }); });
  byId('category').addEventListener('change', (event) => { choose(() => { category = event.target.value; }); });
  byId('export').addEventListener('click', () => {
    const made = { gallery: gallery.title, films: films.filter((film) => stateOf(film).verdict || stateOf(film).note).map((film) => {
      const { verdict, note } = stateOf(film);
      return { id: film.id, title: film.title, ...(verdict ? { verdict, movieChanged: stale(film) || undefined } : {}), ...(note ? { note } : {}) };
    }) };
    const link = h('a', { href: URL.createObjectURL(new Blob([JSON.stringify(made, null, 2) + '\n'], { type: 'application/json' })), download: 'verdicts.json' });
    document.body.append(link); link.click(); link.remove();
  });
  // A verdict of another tab.
  addEventListener('storage', (event) => {
    if (event.key !== KEY) return;
    kept = read() || kept;
    for (const film of films) drawRow(film);
    if (current) {
      drawDecision();
      const note = byId('note');
      if (note && note !== document.activeElement) note.value = stateOf(current).note || '';
    }
  });
  const categories = [...new Set(films.map((film) => film.category).filter(Boolean))].sort();
  byId('category').hidden = categories.length < 2;
  byId('category').append(...categories.map((name) => h('option', { value: name }, name)));
  byId('notice').hidden = stores;
  let wanted = '';
  try { wanted = decodeURIComponent(location.hash.slice(1)); } catch { /* An address that is not whole names no film. */ }
  open(films.find((film) => film.id === wanted) || films.find((film) => film.movie && !stateOf(film).verdict) || films[0]);
})();
`

export function galleryPage(gallery: Gallery): string {
    // A closing tag inside the data would end its element, so no < is in it.
    const data = JSON.stringify(gallery).replaceAll('<', '\\u003c')
    return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; img-src 'self' file: data:; media-src 'self' file: blob:; base-uri 'none'; form-action 'none'">
<title>${escapeHtml(gallery.title)}</title>
<style>${STYLE}</style>
</head>
<body>
<header>
<div class="top">
<h1>${escapeHtml(gallery.title)}</h1>
<p class="sum num" id="sum"></p>
<div class="tools">
<input type="search" id="search" placeholder="Find a film" aria-label="Find a film">
<select id="category" aria-label="Category" hidden><option value="">All categories</option></select>
<button class="plain" type="button" id="export">Export verdicts</button>
</div>
</div>
<div class="chips" id="chips" role="group" aria-label="Filter"></div>
<p class="notice" id="notice" hidden>This browser does not keep verdicts for this page. Export them before you close it.</p>
</header>
<main>
<ol class="list" id="list" aria-label="Films"></ol>
<section class="view" id="view" aria-label="Review"></section>
</main>
<footer aria-label="Keys"><span><kbd>space</kbd> play</span><span><kbd>←</kbd> <kbd>→</kbd> 5 seconds</span><span><kbd>↑</kbd> <kbd>↓</kbd> film</span><span><kbd>g</kbd> good</span><span><kbd>b</kbd> bad</span><span><kbd>n</kbd> note</span><span><kbd>t</kbd> time in the note</span><span><kbd>c</kbd> captions</span><span><kbd>f</kbd> full screen</span><span><kbd>/</kbd> find</span></footer>
<script type="application/json" id="data">${data}</script>
<script>${SCRIPT}</script>
</body>
</html>
`
}
