const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const main = $('#main');
let me = null;
let appName = 'Séance';
let cleanup = null; // appelé quand on quitte une page

/* ---------- Outils ---------- */

// Gabarit HTML qui échappe tout ce qui n'est pas déjà du HTML produit par html``.
class Safe { constructor(s) { this.s = s; } toString() { return this.s; } }
const esc = (v) => (v instanceof Safe ? v.s : Array.isArray(v) ? v.map(esc).join('')
  : v == null || v === false ? '' : String(v).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`));
const html = (parts, ...vals) => new Safe(parts.reduce((out, p, i) => out + esc(vals[i - 1]) + p));
const show = (el, h) => { el.innerHTML = h.toString(); };

async function api(method, url, body, opts = {}) {
  let res;
  try {
    res = await fetch(url, { method, ...(body && { body: JSON.stringify(body), headers: { 'Content-Type': 'application/json' } }), ...opts });
  } catch { throw new Error('Connexion impossible. Vérifiez votre accès à Internet, puis réessayez.'); }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(data.error || 'Une erreur est survenue. Réessayez.'), { status: res.status });
  return data;
}
let toastTimer;
function toast(message) {
  $('#toast').textContent = message;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { $('#toast').textContent = ''; }, 4000);
}
const store = {
  get(k) { try { return localStorage.getItem(k); } catch { return null; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch { /* stockage bloqué */ } },
};
const clock = (s) => {
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = String(Math.floor(s % 60)).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${r}` : `${m}:${r}`;
};
const length = (s) => (s >= 3600 ? `${Math.floor(s / 3600)} h ${String(Math.round((s % 3600) / 60)).padStart(2, '0')}` : `${Math.max(1, Math.round(s / 60))} min`);
const plural = (n, one, many = `${one}s`) => `${n} ${n > 1 ? many : one}`;

// Image d'un titre. Si elle ne charge pas, on montre une image de la vidéo, sinon le nom du titre.
const art = (t, extra = '') => html`<div class="art" data-preview="${t.preview}"><span class="noimg">${t.title}</span>${t.image ? html`<img src="${t.image}" alt="">` : html`<img alt="">`}${extra}</div>`;
function paint(root = document) {
  for (const img of $$('.art img', root)) {
    const fallback = () => {
      const src = img.parentElement?.dataset.preview;
      if (!src) return img.remove();
      const v = Object.assign(document.createElement('video'), { muted: true, playsInline: true, preload: 'metadata' });
      v.onerror = () => v.remove();
      v.src = `${src}#t=25`;
      img.replaceWith(v);
    };
    // L'accueil montre l'affiche nette sur sa version floutée ; les affiches verticales ont leur propre cadrage.
    const shape = () => {
      const box = img.parentElement;
      if (!box || !img.naturalWidth) return;
      box.classList.toggle('tall', img.naturalHeight > img.naturalWidth);
      if (box.closest('.slide')) box.style.setProperty('--poster', `url("${img.src.replace(/["\\\n]/g, encodeURIComponent)}")`);
    };
    if (img.complete) shape(); else img.addEventListener('load', shape, { once: true });
    if (!img.getAttribute('src') || (img.complete && !img.naturalWidth)) fallback(); else img.onerror = fallback;
  }
}

const TYPES = { film: 'Film', serie: 'Série', manga: 'Manga' };
const facts = (t) => [TYPES[t.type], t.year, t.duration && (t.type === 'film' || t.videos) ? length(t.duration) : ''].filter(Boolean).join(', ');
function card(t, sub, bar) {
  return html`<li><a class="card" href="/titre/${t.id}">
    ${art(t, bar && html`<div class="bar"><i style="width:${bar}%"></i></div>`)}
    <h3>${t.title}</h3><p>${sub || facts(t)}</p></a></li>`;
}
const row = (name, items, href) => items.length > 0 && html`<section class="rail"><h2>${href ? html`<a href="${href}">${name}</a>` : name}</h2>
  <div class="track-wrap"><button type="button" class="nav prev" aria-label="${name} : précédents" hidden></button><ul>${items}</ul><button type="button" class="nav next" aria-label="${name} : suivants" hidden></button></div></section>`;
function rails(root = document) {
  for (const r of $$('.rail', root)) {
    const ul = $('ul', r);
    const [prev, next] = $$('.nav', r);
    const update = () => { prev.hidden = ul.scrollLeft < 8; next.hidden = ul.scrollLeft + ul.clientWidth > ul.scrollWidth - 8; };
    prev.onclick = () => ul.scrollBy({ left: -ul.clientWidth * 0.85, behavior: 'smooth' });
    next.onclick = () => ul.scrollBy({ left: ul.clientWidth * 0.85, behavior: 'smooth' });
    ul.addEventListener('scroll', update, { passive: true });
    new ResizeObserver(update).observe(ul);
  }
}

/* ---------- Navigation ---------- */

const ICONS = {
  search: 'M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14zM16 16l5 5',
  home: 'M3 11 12 3l9 8v10h-6v-6H9v6H3z', film: 'M3 5h18v14H3zM7 5v14M17 5v14M3 12h18', serie: 'M3 7h18v13H3zM8 2l4 5 4-5',
  manga: 'M12 6C9 4 6 4 3 5v14c3-1 6-1 9 1 3-2 6-2 9-1V5c-3-1-6-1-9 1zM12 6v14', list: 'M5 3h14v18l-7-5-7 5z', user: 'M12 12a4.5 4.5 0 1 0 0-9 4.5 4.5 0 0 0 0 9zM3 21c1-5 5-7 9-7s8 2 9 7',
};
const icon = (n) => html`<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${ICONS[n]}"/></svg>`;
const brand = () => html`<a class="brand" href="/"><img src="/icon-192.png" alt=""><span>${appName}</span></a>`;
async function logout() {
  try { await api('POST', '/api/logout'); } catch (e) { return toast(e.message); }
  me = null;
  go('/connexion?sortie=1');
}
document.addEventListener('click', (e) => {
  if (e.target.closest('[data-logout]')) logout();
  const open = $('.menu[open]');
  if (open && !open.contains(e.target)) open.open = false;
  const eye = e.target.closest('[data-eye]');
  if (eye) {
    const input = eye.previousElementSibling;
    input.type = input.type === 'password' ? 'text' : 'password';
    eye.textContent = input.type === 'password' ? 'Afficher' : 'Masquer';
  }
});
document.addEventListener('keydown', (e) => {
  const open = e.key === 'Escape' && $('.menu[open]');
  if (open) { open.open = false; $('summary', open).focus(); }
});
const secret = (name, attrs) => html`<div class="secret"><input name="${name}" id="f-${name}" type="password" required ${attrs}><button type="button" data-eye>Afficher</button></div>`;

function chrome() {
  const p = new URLSearchParams(location.search);
  const here = location.pathname === '/catalogue' && p.get('type') ? `/catalogue?type=${p.get('type')}` : location.pathname;
  const link = (href, label, ic) => html`<a href="${href}" ${href === here && html`aria-current="page"`}>${ic && icon(ic)}<span>${label}</span></a>`;
  const film = '/catalogue?type=film';
  const serie = '/catalogue?type=serie';
  const manga = '/catalogue?type=manga';
  document.body.classList.toggle('over', location.pathname === '/');
  document.body.classList.toggle('auth', /^\/(connexion|inscription)$/.test(location.pathname));
  show($('#top'), html`${brand()}
    <nav aria-label="Principal">${link('/', 'Accueil')}${link(film, 'Films')}${link(serie, 'Séries')}${link(manga, 'Mangas')}${link('/ma-liste', 'Ma liste')}${me?.admin && link('/admin/extensions', 'Extensions')}</nav>
    <form class="search" role="search" action="/catalogue">${icon('search')}<input type="search" name="q" aria-label="Rechercher un film, une série ou un manga" placeholder="Rechercher" value="${p.get('q')}"></form>
    ${me ? html`<details class="menu"><summary aria-label="Menu du compte"><span class="avatar">${[...me.name][0].toUpperCase()}</span></summary><div class="panel">
      <div class="who"><strong>${me.name}</strong><br><span>${me.email}</span></div><a href="/compte">Mon compte</a>
      ${me.admin && html`<a href="/admin/extensions">Extensions</a><a href="/admin/decouvrir">Trouver des titres</a><a href="/admin">Gérer le catalogue</a>`}
      <button type="button" data-logout>Se déconnecter</button></div></details>` : html`<a class="btn small" href="/connexion">Se connecter</a>`}`);
  show($('#tabs'), html`${link('/', 'Accueil', 'home')}${link(film, 'Films', 'film')}${link(serie, 'Séries', 'serie')}${link(manga, 'Mangas', 'manga')}${link('/ma-liste', 'Ma liste', 'list')}`);
  show($('#foot'), html`<span>${appName}</span><a href="/droits">Droits et signalement</a>`);
}
const onScroll = () => document.body.classList.toggle('scrolled', scrollY > 30);
addEventListener('scroll', onScroll, { passive: true });

const pages = [
  [/^\/$/, home], [/^\/catalogue$/, catalogue], [/^\/titre\/(\d+)$/, titlePage], [/^\/lire\/(\d+\/\d+)$/, reader], [/^\/ma-liste$/, library],
  [/^\/(connexion|inscription)$/, sign], [/^\/compte$/, account], [/^\/droits$/, rights],
  [/^\/admin$/, admin], [/^\/admin\/extensions$/, extensionsPage], [/^\/admin\/decouvrir$/, discover], [/^\/admin\/(nouveau|\d+)$/, editor],
];
let visit = 0;
async function render() {
  cleanup?.();
  cleanup = null;
  const mine = ++visit;
  chrome();
  document.title = appName;
  for (const [re, page] of pages) {
    const m = re.exec(location.pathname);
    if (!m) continue;
    try { await page(m[1], () => mine === visit); } catch (e) {
      if (mine !== visit) return;
      if (e.status === 401) return go(`/connexion?suite=${encodeURIComponent(location.pathname)}`, true);
      show(main, html`<div class="wrap"><div class="empty"><h1>Page non affichée</h1><p>${e.message}</p><a class="btn" href="/">Retour à l'accueil</a></div></div>`);
    }
    if (mine === visit) { paint(main); rails(main); }
    return;
  }
  show(main, html`<div class="wrap"><div class="empty"><h1>Page introuvable</h1><p>Cette adresse ne mène à rien.</p><a class="btn" href="/catalogue">Voir le catalogue</a></div></div>`);
}
let dirty = false; // formulaire d'administration non enregistré
const canLeave = () => !dirty || confirm('Quitter sans enregistrer vos modifications ?');
function go(url, replace) {
  if (!canLeave()) return;
  dirty = false;
  history[replace ? 'replaceState' : 'pushState'](null, '', url);
  render().then(() => { scrollTo(0, 0); main.focus({ preventScroll: true }); });
}
addEventListener('popstate', () => { dirty = false; render(); });
addEventListener('beforeunload', (e) => { if (dirty) e.preventDefault(); });
document.addEventListener('click', (e) => {
  const a = e.target.closest('a[href]');
  if (!a || a.origin !== location.origin || a.target || a.hasAttribute('download') || e.button || e.metaKey || e.ctrlKey || e.shiftKey) return;
  if (a.getAttribute('href').startsWith('#')) return;
  e.preventDefault();
  go(a.href);
});
document.addEventListener('submit', (e) => {
  if (!e.target.matches('.search')) return;
  e.preventDefault();
  go(`/catalogue?q=${encodeURIComponent(e.target.q.value.trim())}`);
});

// Envoi d'un formulaire avec bouton bloqué et erreur affichée sur place.
function onSubmit(form, fn) {
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = $('button:not([type=button])', form);
    btn.disabled = true;
    $('.error', form).textContent = '';
    try { await fn(Object.fromEntries(new FormData(form))); } catch (err) { $('.error', form).textContent = err.message; }
    btn.disabled = false;
  });
}

/* ---------- Pages publiques ---------- */

async function home(_, live) {
  const [{ featured, resume }, { titles, genres }, lib] = await Promise.all([api('GET', '/api/home'), api('GET', '/api/titles'), me ? api('GET', '/api/library') : { titles: [] }]);
  if (!live()) return;
  const slides = [featured, ...titles.filter((t) => t.id !== featured?.id && t.image)].filter(Boolean).slice(0, 5);
  if (!slides.length) {
    show(main, html`<div class="wrap" style="padding-top:140px"><div class="empty"><p>Le catalogue est vide pour le moment.</p>${me?.admin && html`<a class="btn" href="/admin/nouveau">Ajouter un titre</a>`}</div></div>`);
    return;
  }
  show(main, html`<section class="hero" aria-label="À l'affiche">${slides.map((t, i) => html`<article class="slide ${i === 0 && 'on'}" ${i > 0 && html`inert`}>${art(t)}
      <div class="pitch"><h1>${t.title}</h1><p class="meta">${facts(t)}<span>${t.genres}</span></p><p class="syn">${t.synopsis}</p>
      <div class="row">${t.videos > 0 && html`<a class="btn play" href="/titre/${t.id}?lecture=1">Lecture</a>`}<a class="btn glass" href="/titre/${t.id}">Plus d'infos</a></div></div></article>`)}
      ${slides.length > 1 && html`<div class="dots">${slides.map((t, i) => html`<button type="button" aria-label="Afficher ${t.title}" ${i === 0 && html`aria-current="true"`}></button>`)}</div>`}</section>
    <div class="rails">
      ${row('Reprendre la lecture', resume.map((t) => card(t,
    `${t.type === 'serie' ? `S${t.season} É${t.number}. ` : ''}${t.episode_duration > t.position ? `Encore ${length(t.episode_duration - t.position)}` : ''}`,
    t.episode_duration && Math.min(100, (t.position / t.episode_duration) * 100))))}
      ${row('Ajoutés récemment', titles.slice(0, 15).map((t) => card(t)), '/catalogue')}
      ${row('Ma liste', lib.titles.filter((t) => t.status === 'a_voir' || t.favorite).map((t) => card(t)), '/ma-liste')}
      ${titles.filter((t) => t.type === 'serie').length > 1 && row('Séries', titles.filter((t) => t.type === 'serie').map((t) => card(t)), '/catalogue?type=serie')}
      ${row('Mangas', titles.filter((t) => t.type === 'manga').map((t) => card(t)), '/catalogue?type=manga')}
      ${genres.map((g) => [g, titles.filter((t) => t.genres.split(', ').includes(g))]).filter(([, l]) => l.length > 1 && l.length < titles.length * 0.8)
    .sort((x, y) => y[1].length - x[1].length).slice(0, 8).map(([g, l]) => row(g, l.map((t) => card(t)), `/catalogue?genre=${encodeURIComponent(g)}`))}
    </div>`);
  const all = $$('.slide');
  const dots = $$('.dots button');
  let at = 0;
  const to = (n) => {
    at = n;
    all.forEach((s, i) => { s.classList.toggle('on', i === n); s.inert = i !== n; });
    dots.forEach((d, i) => (i === n ? d.setAttribute('aria-current', 'true') : d.removeAttribute('aria-current')));
  };
  // Défilement automatique, arrêté dès que la personne choisit une affiche ou utilise ses boutons.
  let timer = 0;
  if (all.length > 1 && !matchMedia('(prefers-reduced-motion: reduce)').matches) timer = setInterval(() => { if (!document.hidden && !$('.hero:hover, .hero:focus-within')) to((at + 1) % all.length); }, 7000);
  dots.forEach((d, i) => { d.onclick = () => { clearInterval(timer); to(i); }; });
  cleanup = () => clearInterval(timer);
}

async function catalogue(_, live) {
  const p = new URLSearchParams(location.search);
  const { titles, genres } = await api('GET', `/api/titles?${p}`);
  if (!live()) return;
  const q = p.get('q');
  document.title = `Catalogue – ${appName}`;
  const opt = (v, l, cur) => html`<option value="${v}" ${v === (cur || '') && html`selected`}>${l}</option>`;
  show(main, html`<div class="wrap"><h1>${q ? `Résultats pour « ${q} »` : p.get('genre') || { film: 'Films', serie: 'Séries', manga: 'Mangas' }[p.get('type')] || 'Tout le catalogue'}</h1>
    <div class="filters"><select aria-label="Type" name="type">${opt('', 'Tous les types', p.get('type'))}${opt('film', 'Films', p.get('type'))}${opt('serie', 'Séries', p.get('type'))}${opt('manga', 'Mangas', p.get('type'))}</select>
    <select aria-label="Genre" name="genre">${opt('', 'Tous les genres', p.get('genre'))}${genres.map((g) => opt(g, g, p.get('genre')))}</select></div>
    ${titles.length ? html`<ul class="grid">${titles.map((t) => card(t))}</ul>`
      : html`<div class="empty"><p>Aucun titre ne correspond. Essayez un autre mot ou retirez les filtres.</p><a class="btn" href="/catalogue">Voir tout le catalogue</a></div>`}</div>`);
  for (const s of $$('.filters select')) {
    s.onchange = () => { if (s.value) p.set(s.name, s.value); else p.delete(s.name); go(`/catalogue?${p}`); };
  }
}

async function titlePage(id, live) {
  const t = await api('GET', `/api/titles/${id}`);
  if (!live()) return;
  document.title = `${t.title} – ${appName}`;
  const serie = t.type === 'serie';
  const playable = t.episodes.filter((e) => e.sources.length);
  const chapter = t.type === 'manga' && (t.episodes.find((e) => !e.done) || t.episodes[0]);
  let ep = playable.find((e) => !e.done && e.position > 5) || playable.find((e) => !e.done) || playable[0];
  const seasons = [...new Set(t.episodes.map((e) => e.season))];
  const { mine } = t;
  const similar = (await api('GET', '/api/titles').catch(() => ({ titles: [] }))).titles.filter((x) => x.id !== t.id)
    .map((x) => [x.genres.split(', ').filter((g) => t.genres.split(', ').includes(g)).length, x]).filter(([n]) => n).sort((x, y) => y[0] - x[0]).slice(0, 12);
  if (!live()) return;

  show(main, html`<div class="player" ${!ep && html`hidden`}></div><div class="under" hidden></div>
    <div class="sheet ${!ep && 'fiche'}">${!ep && art(t)}<div>
      ${!t.published && html`<p class="error">Brouillon : vous seul pouvez voir cette page.</p>`}
      <h1>${t.title}</h1>
      <p class="muted">${[TYPES[t.type], t.year, t.country, t.genres].filter(Boolean).join(', ')}</p>
      ${t.synopsis && html`<p class="prose">${t.synopsis}</p>`}
      ${chapter && html`<p><a class="btn" href="/lire/${id}/${chapter.id}">${t.episodes.some((e) => e.done) ? 'Continuer la lecture' : 'Lire'}</a></p>`}
      ${t.watch_url && html`<p><a class="btn" href="${t.watch_url}" target="_blank" rel="noopener">${t.type === 'manga' ? 'Voir' : 'Regarder'} sur ${new URL(t.watch_url, location.href).hostname.replace(/^www\./, '')}</a></p>`}
      ${t.links.length > 0 && html`<div><h2 style="margin-bottom:12px">${t.type === 'manga' ? 'Où lire' : 'Où regarder'}</h2><div class="row">${t.links.map((l) => html`<a class="btn alt" href="${l.url}" target="_blank" rel="noopener">${l.label}</a>`)}</div></div>`}
      ${t.type === 'manga' && t.episodes.length > 0 && html`<section><h2>Chapitres</h2><ul class="eps" style="margin-top:14px">${t.episodes.map((e) => html`
        <li data-ep="${e.id}"><a class="play" href="/lire/${id}/${e.id}"><b>${e.number}</b><span>${e.name || `Chapitre ${e.number}`}</span><span>${plural(e.pages.length, 'page')}</span></a>
        <label class="check"><input type="checkbox" ${e.done ? html`checked` : ''}><span>Lu</span></label></li>`)}</ul></section>`}
      ${serie && seasons.map((s) => html`<section><h2>Saison ${s}</h2><ul class="eps" style="margin-top:14px">${t.episodes.filter((e) => e.season === s).map((e) => html`
        <li data-ep="${e.id}"><button type="button" class="play" ${!e.sources.length && html`disabled`}><b>${e.number}</b><span>${e.name || `Épisode ${e.number}`}</span><span>${e.duration ? clock(e.duration) : ''}</span></button>
        <label class="check"><input type="checkbox" ${e.done ? html`checked` : ''}><span>Vu</span></label></li>`)}</ul></section>`)}
    </div>
    <aside class="track">
      <label><span>Mon suivi</span><select name="status">${[['', 'Pas dans ma liste'], ['a_voir', t.type === 'manga' ? 'À lire' : 'À voir'], ['en_cours', 'En cours'], ['vu', t.type === 'manga' ? 'Lu' : 'Vu']].map(([v, l]) => html`<option value="${v}" ${v === mine.status && html`selected`}>${l}</option>`)}</select></label>
      <button type="button" class="alt fav" aria-pressed="${mine.favorite ? 'true' : 'false'}">${mine.favorite ? 'Dans mes favoris' : 'Ajouter aux favoris'}</button>
      <fieldset class="stars"><legend>Ma note</legend>${[1, 2, 3, 4, 5].map((n) => html`<button type="button" aria-label="${plural(n, 'étoile')}" data-n="${n}">★</button>`)}</fieldset>
      ${t.rating.count > 0 && html`<p class="muted">Moyenne : ${t.rating.average.toFixed(1).replace('.', ',')} sur 5 (${plural(t.rating.count, 'note')})</p>`}
      <dl class="facts">${t.credit && html`<dt>Crédit</dt><dd>${t.credit}</dd>`}${t.licence && html`<dt>Licence</dt><dd>${t.licence}</dd>`}</dl>
      <a href="/droits?titre=${encodeURIComponent(t.title)}">Signaler un problème de droits</a>
    </aside></div><div class="rails flat">${row('Dans le même genre', similar.map(([, x]) => card(x)))}</div>`);

  /* Suivi */
  const needLogin = () => { if (me) return false; go(`/connexion?suite=/titre/${id}`); return true; };
  const status = $('[name=status]');
  const fav = $('.fav');
  const stars = $$('.stars button');
  const drawStars = () => stars.forEach((b) => { b.classList.toggle('on', b.dataset.n <= mine.rating); b.setAttribute('aria-pressed', String(+b.dataset.n === mine.rating)); });
  drawStars();
  const save = async (change, message) => {
    if (needLogin()) return;
    const before = { ...mine };
    Object.assign(mine, change);
    try { await api('PUT', `/api/titles/${id}/tracking`, mine); toast(message); } catch (e) { Object.assign(mine, before); toast(e.message); }
    status.value = mine.status;
    fav.setAttribute('aria-pressed', String(!!mine.favorite));
    fav.textContent = mine.favorite ? 'Dans mes favoris' : 'Ajouter aux favoris';
    drawStars();
  };
  status.onchange = () => save({ status: status.value }, status.value ? 'Ma liste est à jour' : 'Retiré de ma liste');
  fav.onclick = () => save({ favorite: !mine.favorite }, mine.favorite ? 'Retiré des favoris' : 'Ajouté aux favoris');
  stars.forEach((b) => { b.onclick = () => save({ rating: +b.dataset.n === mine.rating ? 0 : +b.dataset.n }, 'Note enregistrée'); });

  /* Lecteur */
  const player = $('.player');
  const under = $('.under');
  let video = null;
  let last = 0;
  const markSeen = (e, done) => {
    e.done = done ? 1 : 0;
    e.position = 0;
    const box = $(`[data-ep="${e.id}"] input`);
    if (box) box.checked = done;
    if (!t.episodes.some((x) => !x.done)) status.value = mine.status = 'vu';
    else status.value = mine.status = t.episodes.some((x) => x.done || x.position) ? 'en_cours' : 'a_voir';
  };
  const send = (e, body, opts) => me && t.published && api('PUT', `/api/episodes/${e.id}/progress`, body, opts).catch(() => {});
  const savePosition = (opts) => {
    if (!video || !ep || !video.currentTime || video.ended || ep.done && video.currentTime < 5) return;
    ep.position = Math.floor(video.currentTime);
    send(ep, { position: ep.position }, opts);
    if (me && mine.status !== 'en_cours') { status.value = mine.status = 'en_cours'; ep.done = 0; }
  };

  function load(e, autoplay, at = e.done ? 0 : e.position || 0) {
    ep = e;
    // Par défaut 480p, pour économiser les données mobiles. Le choix du spectateur est retenu.
    const wanted = store.get('quality') || '480p';
    let i = e.sources.findIndex((s) => s.label === wanted);
    if (i < 0) i = 0;
    show(player, html`<video controls playsinline preload="metadata" ${t.image && html`poster="${t.image}"`} src="${e.sources[i].url}">
      ${e.subtitles.map((s) => html`<track kind="subtitles" srclang="${s.lang}" label="${s.label}" src="${s.url}">`)}</video>`);
    video = $('video');
    const v = video;
    v.addEventListener('loadedmetadata', () => { if (at > 5 && at < v.duration - 5) v.currentTime = at; }, { once: true });
    if (autoplay) v.play().catch(() => {});
    v.ontimeupdate = () => { if (!v.paused && Date.now() - last > 10000) { last = Date.now(); savePosition(); } };
    v.onpause = () => { if (video === v) savePosition(); };
    v.onended = () => {
      markSeen(e, true);
      send(e, { done: true });
      const next = playable[playable.indexOf(e) + 1];
      if (next) load(next, true);
    };
    v.onerror = () => {
      show(player, html`<div class="wrap"><div class="empty"><p>La vidéo ne se charge pas. Vérifiez votre connexion ou choisissez une autre qualité.</p><button type="button">Réessayer</button></div></div>`);
      const pos = v.currentTime || at;
      video = null;
      $('button', player).onclick = () => load(e, true, pos);
    };
    const next = playable[playable.indexOf(e) + 1];
    under.hidden = false;
    show(under, html`${serie && html`<strong>Épisode ${e.number}${e.name && ` : ${e.name}`}</strong>`}
      <label><span>Qualité</span><select>${e.sources.map((s, n) => html`<option value="${n}" ${n === i && html`selected`}>${s.label}</option>`)}</select></label>
      ${t.allow_download ? html`<a class="btn alt" href="/api/episodes/${e.id}/download?source=${i}" download>Télécharger en ${e.sources[i].label}</a>` : ''}
      ${next && html`<button type="button" class="alt next">Épisode suivant</button>`}
      ${!me && html`<span class="muted">Connectez-vous pour reprendre où vous vous arrêtez.</span>`}`);
    $('select', under).onchange = (ev) => {
      store.set('quality', e.sources[ev.target.value].label);
      load(e, video ? !video.paused : true, video?.currentTime || at);
    };
    if (next) $('.next', under).onclick = () => { savePosition(); load(next, true); };
    $$('[data-ep]').forEach((li) => li.classList.toggle('now', +li.dataset.ep === e.id));
  }
  if (ep) load(ep, new URLSearchParams(location.search).has('lecture'));

  for (const li of $$('[data-ep]')) {
    const e = t.episodes.find((x) => x.id === +li.dataset.ep);
    if (e.sources.length) $('.play', li).onclick = () => { savePosition(); load(e, true); scrollTo({ top: 0, behavior: 'smooth' }); };
    $('input', li).onchange = async (ev) => {
      if (!me) { ev.target.checked = false; needLogin(); return; }
      const done = ev.target.checked;
      try { await api('PUT', `/api/episodes/${e.id}/progress`, { done }); markSeen(e, done); } catch (err) { ev.target.checked = !done; toast(err.message); }
    };
  }
  const leave = () => savePosition({ keepalive: true });
  addEventListener('pagehide', leave);
  cleanup = () => { removeEventListener('pagehide', leave); leave(); const v = video; video = null; if (v) { v.onerror = null; v.pause(); v.removeAttribute('src'); v.load(); } };
}

// Lecteur de BD : /lire/<titre>/<chapitre>
async function reader(path, live) {
  const [id, epId] = path.split('/').map(Number);
  const t = await api('GET', `/api/titles/${id}`);
  if (!live()) return;
  const list = t.episodes.filter((e) => e.pages.length);
  const e = list.find((x) => x.id === epId);
  if (!e) throw new Error("Ce chapitre n'est pas disponible.");
  const next = list[list.indexOf(e) + 1];
  const name = `Chapitre ${e.number}${e.name && ` : ${e.name}`}`;
  document.title = `${name} – ${t.title}`;
  show(main, html`<div class="reader"><div class="bar-top"><div><a class="muted" href="/titre/${id}">${t.title}</a><h1>${name}</h1></div>
    <select aria-label="Chapitre">${list.map((x) => html`<option value="${x.id}" ${x === e && html`selected`}>Chapitre ${x.number}</option>`)}</select></div>
    ${e.pages.map((p, i) => html`<img src="${p}" alt="Page ${i + 1} sur ${e.pages.length}" ${i > 1 && html`loading="lazy"`}>`)}
    <div class="row end"><a class="btn alt" href="/titre/${id}">Tous les chapitres</a>${next && html`<a class="btn" href="/lire/${id}/${next.id}">Chapitre suivant</a>`}</div>
    ${t.credit && html`<p class="muted">${t.credit}. ${t.licence}</p>`}</div>`);
  $('.reader select').onchange = (ev) => go(`/lire/${id}/${ev.target.value}`);
  if (!me || !t.published || e.done) return;
  // Le chapitre est marqué « lu » quand la dernière page est chargée et visible.
  const last = $$('.reader img').at(-1);
  const seen = new IntersectionObserver(([x]) => {
    if (!x.isIntersecting || !last.complete || !last.naturalWidth) return;
    seen.disconnect();
    api('PUT', `/api/episodes/${e.id}/progress`, { done: true }).then(() => toast('Chapitre lu')).catch(() => {});
  }, { threshold: [0.1, 0.3, 0.5, 0.8] });
  seen.observe(last);
  cleanup = () => seen.disconnect();
}

async function library(_, live) {
  const { titles } = await api('GET', '/api/library');
  if (!live()) return;
  document.title = `Ma liste – ${appName}`;
  const groups = [['En cours', (t) => t.status === 'en_cours'], ['À voir', (t) => t.status === 'a_voir'], ['Favoris', (t) => t.favorite], ['Vus', (t) => t.status === 'vu']];
  show(main, html`<div class="wrap"><h1 style="margin-bottom:28px">Ma liste</h1>${titles.length ? groups.map(([name, test]) => {
    const list = titles.filter(test);
    return list.length > 0 && html`<section class="section"><h2>${name}</h2><ul class="grid">${list.map((t) => card(t,
      t.type !== 'film' && t.total ? `${t.seen} sur ${plural(t.total, t.type === 'manga' ? 'chapitre' : 'épisode')}` : '', t.type !== 'film' && t.total && (t.seen / t.total) * 100))}</ul></section>`;
  }) : html`<div class="empty"><p>Votre liste est vide. Ouvrez un titre et choisissez « À voir » pour le retrouver ici.</p><a class="btn" href="/catalogue">Parcourir le catalogue</a></div>`}</div>`);
}

function sign(mode) {
  const up = mode === 'inscription';
  const suite = new URLSearchParams(location.search).get('suite') || '/';
  const next = /^\/(?![/\\])/.test(suite) ? suite : '/';
  const q = `?suite=${encodeURIComponent(next)}`;
  document.title = `${up ? 'Créer un compte' : 'Se connecter'} – ${appName}`;
  show(main, html`<div class="login">${brand()}<div class="box">
    ${new URLSearchParams(location.search).has('sortie') && html`<p class="notice" role="status">Vous êtes déconnecté.</p>`}
    <h1>${up ? 'Créer un compte' : 'Connexion'}</h1><p class="muted">${up ? 'Pour suivre vos films, séries et mangas.' : 'Retrouvez votre liste et vos lectures en cours.'}</p>
    <form class="stack">${up && html`<label><span>Nom</span><input name="name" autocomplete="name" required maxlength="60"></label>`}
      <label><span>E-mail</span><input name="email" type="email" autocomplete="email" required></label>
      <div><label for="f-password"><span>Mot de passe</span></label>${secret('password', up ? html`minlength="8" autocomplete="new-password" placeholder="8 caractères au minimum"` : html`autocomplete="current-password"`)}</div>
      <p class="error" role="alert"></p><button>${up ? 'Créer mon compte' : 'Se connecter'}</button></form></div>
    <p class="other">${up ? html`Déjà inscrit ? <a href="/connexion${q}">Se connecter</a>` : html`Pas encore de compte ? <a href="/inscription${q}">Créer un compte</a>`}</p></div>`);
  onSubmit($('form', main), async (d) => {
    await api('POST', up ? '/api/signup' : '/api/login', d);
    await refreshMe();
    go(next, true);
  });
}

function account() {
  if (!me) return go('/connexion?suite=/compte', true);
  document.title = `Mon compte – ${appName}`;
  show(main, html`<div class="wrap narrow"><h1>Mon compte</h1><div class="panels">
    <section class="box profile"><span class="avatar" aria-hidden="true">${[...me.name][0].toUpperCase()}</span><div><h2 style="margin:0">${me.name}</h2><p class="muted">${me.email}</p></div>${me.admin && html`<span class="badge">Administrateur</span>`}</section>
    <section class="box"><h2>Changer le mot de passe</h2><form class="stack">
      <div><label for="f-current"><span>Mot de passe actuel</span></label>${secret('current', html`autocomplete="current-password"`)}</div>
      <div><label for="f-password"><span>Nouveau mot de passe</span></label>${secret('password', html`minlength="8" autocomplete="new-password" placeholder="8 caractères au minimum"`)}</div>
      <p class="error" role="alert"></p><div><button>Enregistrer</button></div></form></section>
    <section class="box split"><div><h2>Session</h2><p class="muted">Vous devrez vous reconnecter pour voir votre liste.</p></div><button type="button" class="danger" data-logout>Se déconnecter</button></section></div></div>`);
  onSubmit($('form', $('.panels')), async (d) => { await api('POST', '/api/password', d); $('form', $('.panels')).reset(); toast('Mot de passe changé'); });
}

function rights() {
  document.title = `Droits et signalement – ${appName}`;
  show(main, html`<div class="wrap narrow"><h1>Droits et signalement</h1><div class="prose" style="margin:20px 0 32px">
    <p>Les vidéos de ce site sont publiées sous licence libre ou avec l'accord de leurs ayants droit. La licence et le crédit figurent sur chaque fiche.</p>
    <p>Si une œuvre vous appartient et ne devrait pas être ici, écrivez-nous.</p></div>
    <form class="stack"><label><span>Titre concerné</span><input name="title" value="${new URLSearchParams(location.search).get('titre')}"></label>
      <label><span>Votre e-mail</span><input name="contact" type="email" required></label>
      <label><span>Message</span><textarea name="message" required></textarea></label>
      <p class="error" role="alert"></p><div><button>Envoyer le signalement</button></div></form></div>`);
  onSubmit($('form', main), async (d) => { await api('POST', '/api/reports', d); $('form', main).reset(); toast('Signalement envoyé'); });
}

/* ---------- Administration ---------- */

const adminHead = (active, action) => html`<div class="bar-top"><h1>Administration</h1>${action}</div>
  <nav class="subnav" aria-label="Administration">${[['/admin', 'Catalogue'], ['/admin/decouvrir', 'Trouver des titres'], ['/admin/extensions', 'Extensions']]
    .map(([href, label]) => html`<a href="${href}" ${href === active && html`aria-current="page"`}>${label}</a>`)}</nav>`;

async function admin(_, live) {
  const { titles, reports, users } = await api('GET', '/api/admin/overview');
  if (!live()) return;
  document.title = `Administration – ${appName}`;
  show(main, html`<div class="wrap">${adminHead('/admin', html`<a class="btn" href="/admin/nouveau">Ajouter à la main</a>`)}
    ${reports.length > 0 && html`<section class="section"><h2>Signalements</h2>${reports.map((r) => html`<div class="empty" style="margin-bottom:14px"><p><strong>${r.title || 'Sans titre'}</strong>, ${new Date(r.created_at * 1000).toLocaleDateString('fr')}</p><p style="white-space:pre-line">${r.message}</p><p class="muted">Répondre à ${r.contact}</p><button type="button" class="alt" data-report="${r.id}">Marquer comme traité</button></div>`)}</section>`}
    <section class="section"><div class="bar-top" style="margin-bottom:14px"><p class="muted">${plural(titles.length, 'titre')}, ${plural(users, 'compte')}</p><input type="search" class="sift" style="width:240px" placeholder="Filtrer les titres" aria-label="Filtrer les titres"></div><div class="scroll"><table class="admin"><thead><tr><th>Titre</th><th>Type</th><th>Licence</th><th>Suivi par</th><th>État</th></tr></thead><tbody>${titles.map((t) => html`<tr>
      <td><a href="/admin/${t.id}">${art(t)}${t.title}</a></td><td>${TYPES[t.type]}</td><td>${t.licence || (t.videos ? 'À renseigner' : 'Fiche seule')}</td><td>${t.followers}</td><td><span class="badge ${!t.published && 'off'}">${t.published ? 'Publié' : 'Brouillon'}</span></td></tr>`)}</tbody></table></div></section></div>`);
  $('.sift').oninput = (e) => { const q = e.target.value.trim().toLowerCase(); for (const tr of $$('.admin tbody tr')) tr.hidden = !tr.textContent.toLowerCase().includes(q); };
  for (const b of $$('[data-report]')) b.onclick = async () => { try { await api('DELETE', `/api/admin/reports/${b.dataset.report}`); render(); } catch (e) { toast(e.message); } };
}

async function extensionsPage(_, live) {
  const { extensions } = await api('GET', '/api/admin/extensions');
  if (!live()) return;
  document.title = `Extensions – ${appName}`;
  show(main, html`<div class="wrap">${adminHead('/admin/extensions')}
    <section class="box install-box"><h2>Installer une extension</h2><p class="muted">Collez l'adresse d'une extension (.js) ou d'un dépôt (.json). Vous verrez son code avant de l'installer.</p>
      <form class="install"><input name="url" type="url" required placeholder="https://" aria-label="Adresse de l'extension ou du dépôt"><button>Continuer</button></form><div class="source"></div></section>
    <section class="section" style="margin-top:36px"><h2>Extensions installées</h2><ul class="exts">${extensions.map((x) => html`<li><div><strong>${x.name}</strong><br><small>${x.description}${x.url && ` Installée depuis ${new URL(x.url).hostname}.`}</small></div>
      ${x.enabled && html`<a class="btn alt small" href="/admin/decouvrir?${new URLSearchParams({ ext: x.id, type: x.types[0] })}">Trouver des titres</a>`}
      ${x.url && html`<button type="button" class="alt small" data-read="${x.url}">Mettre à jour</button><button type="button" class="danger small" data-del="${x.id}">Retirer</button>`}
      <input type="checkbox" class="switch" role="switch" data-ext="${x.id}" aria-label="Activer ${x.name}" ${x.enabled && html`checked`}></li>`)}</ul></section></div>`);
  for (const box of $$('[data-ext]')) {
    box.onchange = async () => {
      try { await api('PUT', '/api/admin/extensions', { id: box.dataset.ext, enabled: box.checked }); render(); } catch (e) { box.checked = !box.checked; toast(e.message); }
    };
  }
  const source = $('.source');
  const read = async (url) => {
    show(source, html`<p class="muted">Lecture…</p>`);
    let r;
    try { r = await api('POST', '/api/admin/extensions/read', { url }); } catch (e) { show(source, html`<p class="error" role="alert">${e.message}</p>`); return; }
    if (r.kind === 'repo') {
      show(source, html`<h2>${r.name}</h2>${r.extensions.length ? html`<ul class="exts">${r.extensions.map((x) => html`<li><div><strong>${x.name}</strong><br><small>${x.description}</small></div><button type="button" class="small" data-read="${x.url}">Choisir</button></li>`)}</ul>` : html`<p>Ce dépôt est vide.</p>`}`);
      return;
    }
    show(source, html`<h2>${r.id}.js</h2><p>Ce code s'exécutera sur votre ordinateur, avec accès à vos fichiers. Installez-le seulement si vous faites confiance à son auteur.</p>
      <pre tabindex="0">${r.code}</pre><button type="button" class="ok">Installer</button>`);
    $('.ok', source).onclick = async (e) => {
      e.target.disabled = true;
      try { const { name } = await api('POST', '/api/admin/extensions/install', { url: r.url, hash: r.hash }); await render(); toast(`${name} est installée`); } catch (err) { e.target.disabled = false; toast(err.message); }
    };
    source.scrollIntoView({ block: 'center' });
  };
  $('.install').onsubmit = (e) => { e.preventDefault(); read(e.target.url.value.trim()); };
  $('.wrap', main).addEventListener('click', async (e) => {
    const b = e.target.closest('[data-read], [data-del]');
    if (!b) return;
    if (b.dataset.read) { read(b.dataset.read); return; }
    if (!confirm('Retirer cette extension ? Les titres déjà ajoutés restent dans le catalogue.')) return;
    try { await api('POST', '/api/admin/extensions/remove', { id: b.dataset.del }); render(); } catch (err) { toast(err.message); }
  });
}

async function discover(_, live) {
  const { extensions } = await api('GET', '/api/admin/extensions');
  if (!live()) return;
  document.title = `Trouver des titres – ${appName}`;
  const p = new URLSearchParams(location.search);
  const active = extensions.filter((x) => x.enabled);
  const many = { film: 'Films', serie: 'Séries', manga: 'Mangas' };
  const choices = active.flatMap((x) => x.types.map((type) => ({ ext: x.id, type, label: `${many[type] || type} – ${x.name}` })));
  const cur = choices.find((c) => c.ext === p.get('ext') && c.type === p.get('type')) || choices[0];
  const q = p.get('q') || '';
  show(main, html`<div class="wrap">${adminHead('/admin/decouvrir')}
    ${cur ? html`<form class="filters finder"><select name="source" aria-label="Source">${choices.map((c, i) => html`<option value="${i}" ${c === cur && html`selected`}>${c.label}</option>`)}</select>
      <input type="search" name="q" value="${q}" placeholder="Titre à chercher" aria-label="Titre à chercher"><button>Chercher</button></form>
      <div class="bar-top"><h2>${q ? `Résultats pour « ${q} »` : 'Les plus populaires'}</h2><button type="button" class="alt all" hidden>Tout ajouter</button></div>
      <ul class="grid found"></ul><p class="muted state" role="status">Recherche en cours…</p><button type="button" class="alt more" hidden>Voir plus</button>`
    : html`<div class="empty"><p>Activez au moins une extension pour chercher des titres.</p><a class="btn" href="/admin/extensions">Voir les extensions</a></div>`}</div>`);
  if (!cur) return;
  const form = $('.finder');
  const open = () => { const c = choices[form.source.value]; go(`/admin/decouvrir?${new URLSearchParams({ ext: c.ext, type: c.type, q: form.q.value.trim() })}`); };
  form.onsubmit = (e) => { e.preventDefault(); open(); };
  form.source.onchange = open;

  const list = $('.found');
  const state = $('.state');
  const more = $('.more');
  const all = $('.all');
  const added = (b, id) => b.replaceWith(Object.assign(document.createElement('a'), { className: 'btn alt small', href: `/titre/${id}`, textContent: 'Voir la fiche' }));
  const add = async (b) => {
    b.disabled = true;
    b.textContent = 'Ajout…';
    try { added(b, (await api('POST', '/api/admin/import', { ext: cur.ext, id: b.dataset.add })).id); return true; } catch (e) {
      b.disabled = false;
      b.textContent = 'Ajouter';
      toast(e.message);
      return false;
    }
  };
  list.onclick = (e) => { const b = e.target.closest('[data-add]'); if (b) add(b); };
  all.onclick = async () => {
    all.disabled = true;
    const todo = $$('[data-add]:not(:disabled)', list);
    let ok = 0;
    for (const [i, b] of todo.entries()) {
      if (!live()) return;
      all.textContent = `${i + 1} sur ${todo.length}`;
      if (await add(b)) ok++;
    }
    all.disabled = false;
    all.textContent = 'Tout ajouter';
    toast(`${plural(ok, 'titre ajouté', 'titres ajoutés')}${ok < todo.length ? `, ${todo.length - ok} impossible(s)` : ''}`);
  };
  let page = 0;
  const load = async () => {
    more.hidden = true;
    state.textContent = 'Recherche en cours…';
    try {
      const { results } = await api('GET', `/api/admin/discover?${new URLSearchParams({ ext: cur.ext, type: cur.type, q, page: page + 1 })}`);
      if (!live()) return;
      page++;
      list.insertAdjacentHTML('beforeend', results.map((r) => html`<li class="card">${art(r)}<h3>${r.title}</h3><p>${facts(r)}</p>${r.added
        ? html`<a class="btn alt small" href="/titre/${r.added}">Voir la fiche</a>` : html`<button type="button" class="btn small" data-add="${r.id}">Ajouter</button>`}</li>`).join(''));
      paint(list);
      state.textContent = results.length || page > 1 ? '' : 'Aucun résultat. Essayez le titre original ou une autre source.';
      more.hidden = results.length < 24;
      all.hidden = !$('[data-add]', list);
    } catch (e) { if (live()) { state.textContent = e.message; more.hidden = false; } }
  };
  more.onclick = load;
  load();
}

const LICENCES = ['Creative Commons Attribution', 'Creative Commons Attribution, partage à l’identique', 'Domaine public', 'Contrat avec l’ayant droit', 'Œuvre personnelle'];
const seconds = (v) => {
  const p = v.trim().split(':').map(Number);
  if (!v.trim() || p.some(Number.isNaN)) return 0;
  return p.length === 1 ? Math.round(p[0] * 60) : p.reduce((a, b) => a * 60 + b, 0);
};

async function editor(id, live) {
  if (!me?.admin) throw Object.assign(new Error('Réservé aux administrateurs.'), { status: me ? 403 : 401 });
  const isNew = id === 'nouveau';
  const t = isNew ? { type: 'film', episodes: [], published: 0 } : await api('GET', `/api/titles/${id}`);
  if (!live()) return;
  document.title = `${isNew ? 'Ajouter un titre' : t.title} – ${appName}`;
  const fileRow = (kind, s = {}) => html`<div class="file ${kind === 'sub' ? 'sub' : ''}" data-${kind}>
    <input data-label value="${s.label}" aria-label="${kind === 'sub' ? 'Nom de la langue' : 'Qualité'}" placeholder="${kind === 'sub' ? 'Français' : '480p'}">
    ${kind === 'sub' && html`<input data-lang value="${s.lang}" aria-label="Code de la langue" placeholder="fr">`}
    <input data-url value="${s.url}" aria-label="Adresse du fichier" placeholder="https://… ou envoyez un fichier">
    <button type="button" class="alt" data-send="${kind === 'sub' ? '.vtt,.srt' : '.mp4,.webm,.m4v'}">Envoyer un fichier</button><button type="button" class="alt" data-remove>Retirer</button></div>`;
  const epBlock = (e = {}) => html`<fieldset data-episode="${e.id}"><legend></legend>
    <div class="two serie-only"><label><span>Saison</span><input data-season type="number" min="0" value="${e.season ?? 1}"></label><label><span>Épisode</span><input data-number type="number" min="0" value="${e.number ?? 1}"></label><label><span>Titre de l'épisode</span><input data-name value="${e.name}"></label></div>
    <label><span>Durée</span><input data-duration value="${e.duration ? clock(e.duration) : ''}" placeholder="1:32:00"><small>Remplie automatiquement si elle est vide et que la vidéo est lisible.</small></label>
    <div class="lines" data-list="src">${(e.sources?.length ? e.sources : [{}]).map((s) => fileRow('src', s))}</div>
    <div class="lines" data-list="sub">${(e.subtitles || []).map((s) => fileRow('sub', s))}</div>
    <div class="row"><button type="button" class="alt" data-add="src">Ajouter une qualité</button><button type="button" class="alt" data-add="sub">Ajouter des sous-titres</button><button type="button" class="alt serie-only" data-drop>Supprimer l'épisode</button></div></fieldset>`;

  show(main, html`<div class="wrap" style="max-width:1000px"><p style="margin-bottom:10px"><a class="muted" href="/admin">Retour au catalogue</a></p><h1 style="margin-bottom:28px">${isNew ? 'Ajouter un titre' : `Modifier ${t.title}`}</h1><form class="stack">
    <div class="two"><label><span>Type</span><select name="type"><option value="film">Film</option><option value="serie" ${t.type === 'serie' && html`selected`}>Série</option><option value="manga" ${t.type === 'manga' && html`selected`}>Manga</option></select></label>
      <label><span>Titre</span><input name="title" required value="${t.title}"></label><label><span>Année</span><input name="year" type="number" min="1888" max="2100" value="${t.year}"></label></div>
    <label><span>Résumé</span><textarea name="synopsis">${t.synopsis}</textarea></label>
    <div class="two"><label><span>Genres</span><input name="genres" value="${t.genres}" placeholder="Comédie, Drame"><small>Séparés par des virgules.</small></label><label><span>Pays</span><input name="country" value="${t.country}"></label></div>
    <div><strong style="display:block;margin-bottom:5px">Image (format paysage)</strong><div class="file" style="grid-template-columns:minmax(0,1fr) auto"><input name="image" data-url aria-label="Adresse de l'image" value="${t.image}" placeholder="https://… ou envoyez un fichier"><button type="button" class="alt" data-send=".jpg,.jpeg,.png,.webp">Envoyer un fichier</button></div></div>
    <fieldset><legend>Vidéos</legend><div class="lines" id="eps">${(t.episodes.length ? t.episodes : [{}]).map(epBlock)}</div><div class="serie-only"><button type="button" class="alt" id="add-ep">Ajouter un épisode</button></div>
      <label><span>Lien « où regarder »</span><input name="watch_url" value="${t.watch_url}" placeholder="https://"><small>Pour suivre un titre sans l'héberger : le lien vers sa plateforme officielle.</small></label></fieldset>
    <fieldset><legend>Droits</legend><div class="two"><label><span>Licence</span><select name="licence"><option value="">Choisir</option>${[...new Set([...LICENCES, t.licence].filter(Boolean))].map((l) => html`<option ${l === t.licence && html`selected`}>${l}</option>`)}</select></label><label><span>Crédit affiché</span><input name="credit" value="${t.credit}" placeholder="Auteur ou producteur"></label></div>
      <label><span>Preuve des droits</span><input name="licence_proof" value="${t.licence_proof}" placeholder="Lien vers la page de licence, ou référence du contrat"><small>Visible seulement ici. Obligatoire pour publier une vidéo.</small></label>
      <label class="check"><input type="checkbox" name="allow_download" ${t.allow_download ? html`checked` : ''}><span>La licence permet le téléchargement</span></label></fieldset>
    <label class="check"><input type="checkbox" name="published" ${t.published ? html`checked` : ''}><span>Publier dans le catalogue</span></label>
    <label class="check"><input type="checkbox" name="featured" ${t.featured ? html`checked` : ''}><span>Mettre en avant sur la page d'accueil</span></label>
    <p class="error" role="alert"></p><div class="row"><button>Enregistrer</button>${!isNew && html`<a class="btn alt" href="/titre/${id}">Voir la fiche</a><button type="button" class="danger" id="delete">Supprimer le titre</button>`}</div></form></div>`);

  const form = $('form', main);
  const eps = $('#eps');
  form.addEventListener('input', () => { dirty = true; });
  const refresh = () => {
    const serie = form.type.value === 'serie';
    $$('.serie-only', form).forEach((x) => { x.style.display = serie ? '' : 'none'; });
    $$('[data-episode]', eps).forEach((f, i) => { f.style.display = serie || (i === 0 && form.type.value === 'film') ? '' : 'none'; $('legend', f).textContent = serie ? `Saison ${$('[data-season]', f).value}, épisode ${$('[data-number]', f).value}` : 'Film'; });
  };
  refresh();
  form.type.onchange = refresh;
  eps.addEventListener('input', refresh);
  const add = (el, h) => { el.insertAdjacentHTML('beforeend', h.toString()); dirty = true; refresh(); };
  const probe = (input) => { // lit la durée de la vidéo si le champ est vide
    const f = input.closest('[data-episode]');
    const d = f && $('[data-duration]', f);
    if (!d || d.value || !input.closest('[data-src]') || !input.value) return;
    const v = document.createElement('video');
    v.preload = 'metadata';
    v.onloadedmetadata = () => { if (!d.value && Number.isFinite(v.duration)) d.value = clock(v.duration); };
    v.src = input.value;
  };
  form.addEventListener('change', (e) => { if (e.target.matches('[data-url]')) probe(e.target); });
  form.addEventListener('click', (e) => {
    const b = e.target.closest('button[type=button]');
    if (!b) return;
    if (b.dataset.add) add($(`[data-list=${b.dataset.add}]`, b.closest('fieldset')), fileRow(b.dataset.add));
    if (b.hasAttribute('data-remove')) { b.closest('.file').remove(); dirty = true; }
    if (b.hasAttribute('data-drop')) { b.closest('fieldset').remove(); dirty = true; }
    if (b.id === 'add-ep') {
      const prev = $$('[data-episode]', eps).at(-1);
      add(eps, epBlock({ season: prev ? $('[data-season]', prev).value : 1, number: prev ? +$('[data-number]', prev).value + 1 : 1 }));
    }
    if (b.dataset.send) pick(b);
  });
  let uploading = 0;
  function pick(b) {
    const input = Object.assign(document.createElement('input'), { type: 'file', accept: b.dataset.send });
    input.onchange = () => {
      const file = input.files[0];
      if (!file) return;
      const xhr = new XMLHttpRequest(); // fetch ne donne pas l'avancement d'un envoi
      const done = (msg) => { uploading--; b.disabled = false; b.textContent = 'Envoyer un fichier'; toast(msg); };
      uploading++;
      b.disabled = true;
      b.textContent = '0 %';
      xhr.upload.onprogress = (p) => { b.textContent = `${Math.floor((p.loaded / p.total) * 100)} %`; };
      xhr.onerror = () => done("L'envoi a été interrompu. Réessayez.");
      xhr.onload = () => {
        let r = {};
        try { r = JSON.parse(xhr.responseText); } catch { /* réponse vide */ }
        if (!r.url) return done(r.error || "L'envoi a échoué. Réessayez.");
        const field = $('[data-url]', b.closest('.file'));
        field.value = r.url;
        dirty = true;
        probe(field);
        done('Fichier envoyé');
      };
      xhr.open('PUT', `/api/admin/upload?name=${encodeURIComponent(file.name)}`);
      xhr.send(file);
    };
    input.click();
  }
  const files = (f, kind) => $$(`[data-${kind}]`, f).map((r) => ({ label: $('[data-label]', r).value, lang: $('[data-lang]', r)?.value, url: $('[data-url]', r).value }));
  onSubmit(form, async (d) => {
    if (uploading) throw new Error("Attendez la fin de l'envoi des fichiers.");
    for (const k of ['allow_download', 'published', 'featured']) d[k] = form[k].checked;
    d.episodes = $$('[data-episode]', eps).map((f) => ({
      id: f.dataset.episode, season: $('[data-season]', f).value, number: $('[data-number]', f).value, name: $('[data-name]', f).value,
      duration: seconds($('[data-duration]', f).value), sources: files(f, 'src'), subtitles: files(f, 'sub'),
    }));
    const r = await api(isNew ? 'POST' : 'PUT', `/api/admin/titles${isNew ? '' : `/${id}`}`, d);
    dirty = false;
    toast('Titre enregistré');
    go(`/admin/${r.id}`, true);
  });
  const del = $('#delete');
  if (del) del.onclick = async () => {
    if (!confirm(`Supprimer « ${t.title} » et le suivi des spectateurs ? Cette action est définitive.`)) return;
    try { await api('DELETE', `/api/admin/titles/${id}`); dirty = false; go('/admin'); toast('Titre supprimé'); } catch (e) { toast(e.message); }
  };
}

/* ---------- Démarrage ---------- */

async function refreshMe() { const r = await api('GET', '/api/me'); me = r.user; appName = r.app; }
try { await refreshMe(); } catch { /* la page affichera l'erreur */ }
render();
