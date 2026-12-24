// Séance : serveur web sans aucune dépendance (Node.js 22.13 ou plus récent).
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { openDb } from './db.js';
import { loadExtensions, readSource, installExtension } from './extensions.js';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const DATA = process.env.DATA_DIR || path.join(ROOT, 'data');
const UPLOADS = path.join(DATA, 'uploads');
const PUBLIC = path.join(ROOT, 'public');
const PORT = Number(process.env.PORT || 3000);
const APP_NAME = process.env.APP_NAME || 'Séance';
const HTTPS = process.env.HTTPS === '1'; // à activer en ligne, derrière un proxy HTTPS
const TRUST_PROXY = process.env.TRUST_PROXY === '1';
const MAX_UPLOAD = Number(process.env.MAX_UPLOAD_MB || 4096) * 1024 * 1024;
const SESSION_DAYS = 30;

fs.mkdirSync(UPLOADS, { recursive: true });
const db = openDb(path.join(DATA, 'seance.db'));
const EXT_DIR = path.join(ROOT, 'extensions');
const extensions = await loadExtensions(EXT_DIR);
const scrypt = promisify(crypto.scrypt);
const now = () => Math.floor(Date.now() / 1000);
const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');

class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}
const fail = (status, message) => { throw new HttpError(status, message); };

/* ---------- Comptes ---------- */

async function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  return `${salt.toString('hex')}:${(await scrypt(password, salt, 64)).toString('hex')}`;
}
async function checkPassword(password, stored) {
  const [salt, hash] = stored.split(':');
  const got = await scrypt(password, Buffer.from(salt, 'hex'), 64);
  return crypto.timingSafeEqual(got, Buffer.from(hash, 'hex'));
}
const DUMMY_HASH = await hashPassword(crypto.randomBytes(12).toString('hex'));

async function ensureAdmin() {
  if (db.prepare('SELECT 1 FROM users WHERE is_admin = 1').get()) return;
  const email = (process.env.ADMIN_EMAIL || 'admin@seance.local').toLowerCase();
  const password = process.env.ADMIN_PASSWORD || crypto.randomBytes(9).toString('base64url');
  db.prepare('INSERT INTO users (email, name, password, is_admin, created_at) VALUES (?,?,?,1,?)')
    .run(email, 'Administrateur', await hashPassword(password), now());
  console.log('\nCompte administrateur créé (notez-le, il ne sera plus affiché) :');
  console.log(`  E-mail       : ${email}`);
  console.log(`  Mot de passe : ${process.env.ADMIN_PASSWORD ? '(celui de ADMIN_PASSWORD)' : password}\n`);
}

function cookieHeader(token, maxAge) {
  return `sid=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${HTTPS ? '; Secure' : ''}`;
}
function startSession(res, userId) {
  const token = crypto.randomBytes(32).toString('base64url');
  db.prepare('DELETE FROM sessions WHERE expires_at < ?').run(now());
  db.prepare('INSERT INTO sessions (token, user_id, expires_at) VALUES (?,?,?)')
    .run(sha(token), userId, now() + SESSION_DAYS * 86400);
  res.setHeader('Set-Cookie', cookieHeader(token, SESSION_DAYS * 86400));
}
const readSid = (req) => /(?:^|;\s*)sid=([\w-]+)/.exec(req.headers.cookie || '')?.[1];
function currentUser(req) {
  const sid = readSid(req);
  if (!sid) return null;
  return db.prepare(`SELECT u.id, u.email, u.name, u.is_admin FROM sessions s
    JOIN users u ON u.id = s.user_id WHERE s.token = ? AND s.expires_at > ?`).get(sha(sid), now()) || null;
}

// Limite simple contre les essais de mots de passe en série et le spam.
const hits = new Map();
function limit(req, name, max, seconds) {
  const fwd = TRUST_PROXY && req.headers['x-forwarded-for']?.split(',').pop().trim();
  const key = `${name}:${fwd || req.socket.remoteAddress}`;
  const recent = (hits.get(key) || []).filter((t) => t > now() - seconds);
  if (recent.length >= max) fail(429, 'Trop de tentatives. Réessayez dans quelques minutes.');
  recent.push(now());
  hits.set(key, recent);
}
setInterval(() => {
  for (const [k, v] of hits) if (v.at(-1) < now() - 3600) hits.delete(k);
}, 600_000).unref();

/* ---------- Lecture et validation des données ---------- */

async function readJson(req) {
  if (!/^application\/json/.test(req.headers['content-type'] || '')) fail(415, 'Format attendu : JSON.');
  const chunks = [];
  let size = 0;
  for await (const c of req) {
    size += c.length;
    if (size > 1_000_000) fail(413, 'Données trop volumineuses.');
    chunks.push(c);
  }
  let body;
  try { body = JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch { fail(400, 'Données illisibles.'); }
  if (!body || typeof body !== 'object' || Array.isArray(body)) fail(400, 'Données illisibles.');
  return body;
}
const text = (v, max = 300) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const int = (v, min, max) => {
  const n = Math.round(Number(v));
  return v !== '' && v != null && Number.isFinite(n) && n >= min && n <= max ? n : null;
};
function url(v, label) {
  const s = text(v, 2000);
  if (!s) return '';
  if (/^\/media\/[\w-]+\.\w+$/.test(s)) return s;
  try { if (['http:', 'https:'].includes(new URL(s).protocol)) return s; } catch { /* invalide */ }
  fail(400, `${label} : l'adresse doit commencer par https:// (ou être un fichier envoyé).`);
}

function parseTitle(b) {
  const t = {
    type: ['serie', 'manga'].includes(b.type) ? b.type : 'film',
    title: text(b.title, 200),
    year: int(b.year, 1888, 2100),
    synopsis: text(b.synopsis, 4000),
    genres: text(b.genres, 200).split(',').map((g) => g.trim()).filter(Boolean).join(', '),
    country: text(b.country, 100),
    image: url(b.image, 'Image'),
    watch_url: url(b.watch_url, 'Lien « où regarder »'),
    licence: text(b.licence, 100),
    licence_proof: text(b.licence_proof, 1000),
    credit: text(b.credit, 300),
    allow_download: b.allow_download ? 1 : 0,
    published: b.published ? 1 : 0,
    featured: b.featured ? 1 : 0,
  };
  if (!t.title) fail(400, 'Le titre est obligatoire.');
  const episodes = (Array.isArray(b.episodes) ? b.episodes : []).slice(0, 2000).map((e, i) => {
    const where = { serie: `Épisode ${i + 1}`, manga: `Chapitre ${i + 1}` }[t.type] || 'Vidéo';
    return {
      id: int(e.id, 1, Number.MAX_SAFE_INTEGER),
      season: t.type !== 'film' ? int(e.season, 0, 9999) ?? 1 : 1,
      number: t.type !== 'film' ? int(e.number, 0, 9999) ?? i + 1 : 1,
      name: text(e.name, 200),
      duration: int(e.duration, 0, 200000) ?? 0,
      sources: (e.sources || []).slice(0, 10)
        .map((s) => ({ label: text(s.label, 20) || 'Vidéo', url: url(s.url, where) })).filter((s) => s.url),
      subtitles: (e.subtitles || []).slice(0, 20)
        .map((s) => ({ label: text(s.label, 40) || 'Sous-titres', lang: text(s.lang, 10) || 'fr', url: url(s.url, 'Sous-titres') }))
        .filter((s) => s.url),
      pages: Array.isArray(e.pages) ? e.pages.slice(0, 500).map((p) => url(p, where)).filter(Boolean) : null, // null : ne pas toucher aux pages
    };
  });
  if (t.type === 'film') episodes.splice(1);
  if (t.type === 'manga') episodes.splice(0, episodes.length, ...episodes.filter((e) => e.id || e.pages?.length));
  const seen = new Set();
  for (const e of episodes) {
    const k = `${e.season}-${e.number}`;
    if (seen.has(k)) fail(400, `La saison ${e.season} contient deux fois l'épisode ${e.number}.`);
    seen.add(k);
  }
  // Aucune vidéo n'est mise en ligne sans licence ni preuve des droits.
  const hasVideo = episodes.some((e) => e.sources.length || e.pages?.length);
  if (t.published && hasVideo && (!t.licence || !t.licence_proof)) {
    fail(400, 'Pour publier une vidéo, indiquez la licence et la preuve des droits. Vous pouvez aussi enregistrer en brouillon.');
  }
  return { t, episodes };
}

const TITLE_COLS = ['type', 'title', 'year', 'synopsis', 'genres', 'country', 'image', 'watch_url', 'licence',
  'licence_proof', 'credit', 'allow_download', 'published', 'featured'];

function transaction(fn) {
  db.exec('BEGIN');
  try { const r = fn(); db.exec('COMMIT'); return r; } catch (e) { db.exec('ROLLBACK'); throw e; }
}

function saveTitle(id, { t, episodes }) {
  return transaction(() => {
    const values = TITLE_COLS.map((c) => t[c]);
    if (id) {
      const r = db.prepare(`UPDATE titles SET ${TITLE_COLS.map((c) => `${c} = ?`).join(', ')} WHERE id = ?`).run(...values, id);
      if (!r.changes) fail(404, 'Titre introuvable.');
    } else {
      id = Number(db.prepare(`INSERT INTO titles (${TITLE_COLS.join(', ')}, created_at)
        VALUES (${TITLE_COLS.map(() => '?').join(', ')}, ?)`).run(...values, now()).lastInsertRowid);
    }
    if (t.featured) db.prepare('UPDATE titles SET featured = 0 WHERE id <> ?').run(id);
    // On garde l'identifiant des épisodes existants pour ne pas perdre la progression des spectateurs.
    const existing = new Set(db.prepare('SELECT id FROM episodes WHERE title_id = ?').all(id).map((r) => r.id));
    const kept = new Set(episodes.map((e) => e.id).filter((x) => existing.has(x)));
    for (const old of existing) if (!kept.has(old)) db.prepare('DELETE FROM episodes WHERE id = ?').run(old);
    for (const e of episodes) {
      const v = [e.season, e.number, e.name, e.duration, JSON.stringify(e.sources), JSON.stringify(e.subtitles)];
      if (kept.delete(e.id)) {
        db.prepare('UPDATE episodes SET season=?, number=?, name=?, duration=?, sources=?, subtitles=?, pages=COALESCE(?, pages) WHERE id=?').run(...v, e.pages && JSON.stringify(e.pages), e.id);
      } else {
        db.prepare('INSERT INTO episodes (season, number, name, duration, sources, subtitles, pages, title_id) VALUES (?,?,?,?,?,?,?,?)').run(...v, JSON.stringify(e.pages || []), id);
      }
    }
    return id;
  });
}

const episodesOf = (id, userId) => db.prepare(`SELECT e.*, p.position, p.done FROM episodes e
  LEFT JOIN progress p ON p.episode_id = e.id AND p.user_id = ?
  WHERE e.title_id = ? ORDER BY e.season, e.number`).all(userId || 0, id)
  .map((e) => ({ ...e, sources: JSON.parse(e.sources), subtitles: JSON.parse(e.subtitles), pages: JSON.parse(e.pages) }));

const CARD = `t.id, t.type, t.title, t.year, t.genres, t.image, t.country, t.synopsis, t.created_at,
  (SELECT json_extract(e.sources, '$[0].url') FROM episodes e WHERE e.title_id = t.id AND e.sources <> '[]' ORDER BY e.season, e.number LIMIT 1) AS preview,
  (SELECT COUNT(*) FROM episodes e WHERE e.title_id = t.id AND e.sources <> '[]') AS videos,
  (SELECT SUM(duration) FROM episodes e WHERE e.title_id = t.id) AS duration`;

// Minuscules sans accents, pour que « elephant » trouve « Éléphant ».
const fold = (s) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
db.function('fold', { deterministic: true }, (s) => fold(String(s ?? '')));

/* ---------- API ---------- */

const routes = [];
const route = (method, pattern, access, handler) =>
  routes.push({ method, re: new RegExp(`^${pattern.replace(/:id/g, '(\\d+)')}$`), access, handler });

route('GET', '/api/me', 'all', ({ user }) => ({ app: APP_NAME, user: user && { name: user.name, email: user.email, admin: !!user.is_admin } }));

route('POST', '/api/signup', 'all', async ({ req, res }) => {
  limit(req, 'signup', 10, 3600);
  const b = await readJson(req);
  const email = text(b.email, 200).toLowerCase();
  const name = text(b.name, 60);
  if (!name) fail(400, 'Indiquez votre nom.');
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) fail(400, "L'adresse e-mail n'est pas valide.");
  if (typeof b.password !== 'string' || b.password.length < 8 || b.password.length > 200) fail(400, 'Le mot de passe doit contenir au moins 8 caractères.');
  const hash = await hashPassword(b.password);
  if (db.prepare('SELECT 1 FROM users WHERE email = ?').get(email)) fail(409, 'Un compte existe déjà avec cette adresse. Connectez-vous.');
  const r = db.prepare('INSERT INTO users (email, name, password, created_at) VALUES (?,?,?,?)').run(email, name, hash, now());
  startSession(res, Number(r.lastInsertRowid));
  return { ok: true };
});

route('POST', '/api/login', 'all', async ({ req, res }) => {
  limit(req, 'login', 10, 600);
  const b = await readJson(req);
  const u = db.prepare('SELECT * FROM users WHERE email = ?').get(text(b.email, 200).toLowerCase());
  const ok = await checkPassword(String(b.password || '').slice(0, 200), u?.password || DUMMY_HASH);
  if (!u || !ok) fail(401, 'E-mail ou mot de passe incorrect.');
  startSession(res, u.id);
  return { ok: true };
});

route('POST', '/api/logout', 'all', ({ req, res }) => {
  const sid = readSid(req);
  if (sid) db.prepare('DELETE FROM sessions WHERE token = ?').run(sha(sid));
  res.setHeader('Set-Cookie', cookieHeader('', 0));
  return { ok: true };
});

route('POST', '/api/password', 'user', async ({ req, res, user }) => {
  limit(req, 'password', 10, 600);
  const b = await readJson(req);
  const u = db.prepare('SELECT password FROM users WHERE id = ?').get(user.id);
  if (!(await checkPassword(String(b.current || '').slice(0, 200), u.password))) fail(400, 'Le mot de passe actuel est incorrect.');
  if (typeof b.password !== 'string' || b.password.length < 8 || b.password.length > 200) fail(400, 'Le nouveau mot de passe doit contenir au moins 8 caractères.');
  db.prepare('UPDATE users SET password = ? WHERE id = ?').run(await hashPassword(b.password), user.id);
  db.prepare('DELETE FROM sessions WHERE user_id = ?').run(user.id);
  startSession(res, user.id);
  return { ok: true };
});

route('GET', '/api/titles', 'all', ({ query }) => {
  const where = ['t.published = 1'];
  const args = [];
  const q = fold(text(query.get('q') || '', 100));
  if (q) {
    where.push("instr(fold(t.title || ' ' || t.genres || ' ' || t.country || ' ' || t.credit), ?) > 0");
    args.push(q);
  }
  if (['film', 'serie', 'manga'].includes(query.get('type'))) { where.push('t.type = ?'); args.push(query.get('type')); }
  const genre = text(query.get('genre') || '', 60);
  if (genre) { where.push("instr(', ' || t.genres || ',', ', ' || ? || ',') > 0"); args.push(genre); }
  const titles = db.prepare(`SELECT ${CARD} FROM titles t WHERE ${where.join(' AND ')} ORDER BY t.created_at DESC, t.id DESC LIMIT 500`).all(...args);
  const genres = [...new Set(db.prepare('SELECT genres FROM titles WHERE published = 1').all()
    .flatMap((r) => r.genres.split(', ')).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'fr'));
  return { titles, genres };
});

route('GET', '/api/home', 'all', ({ user }) => {
  const featured = db.prepare(`SELECT ${CARD} FROM titles t WHERE t.published = 1 ORDER BY t.featured DESC, t.id DESC LIMIT 1`).get() || null;
  // Reprise : pour chaque titre, le dernier épisode commencé mais pas terminé.
  const resume = user ? db.prepare(`SELECT ${CARD}, e.id AS episode_id, e.season, e.number, e.name AS episode_name,
      p.position, e.duration AS episode_duration, MAX(p.updated_at) AS updated_at
    FROM progress p JOIN episodes e ON e.id = p.episode_id JOIN titles t ON t.id = e.title_id
    WHERE p.user_id = ? AND p.done = 0 AND p.position > 5 AND t.published = 1
    GROUP BY t.id ORDER BY updated_at DESC LIMIT 6`).all(user.id) : [];
  return { featured, resume };
});

route('GET', '/api/titles/:id', 'all', ({ params: [id], user }) => {
  const t = db.prepare('SELECT * FROM titles WHERE id = ?').get(id);
  if (!t || (!t.published && !user?.is_admin)) fail(404, "Ce titre n'est pas disponible.");
  const mine = user ? db.prepare('SELECT status, favorite, rating FROM tracking WHERE user_id = ? AND title_id = ?').get(user.id, id) : null;
  const r = db.prepare('SELECT AVG(rating) AS average, COUNT(rating) AS count FROM tracking WHERE title_id = ? AND rating > 0').get(id);
  if (!user?.is_admin) delete t.licence_proof;
  return { ...t, links: JSON.parse(t.links), episodes: episodesOf(id, user?.id), mine: mine || { status: '', favorite: 0, rating: 0 }, rating: r };
});

route('PUT', '/api/titles/:id/tracking', 'user', async ({ req, params: [id], user }) => {
  const b = await readJson(req);
  if (!db.prepare('SELECT 1 FROM titles WHERE id = ? AND published = 1').get(id)) fail(404, "Ce titre n'est pas disponible.");
  const status = ['', 'a_voir', 'en_cours', 'vu'].includes(b.status) ? b.status : '';
  const v = [status, b.favorite ? 1 : 0, int(b.rating, 0, 5) ?? 0, now()];
  db.prepare(`INSERT INTO tracking (user_id, title_id, status, favorite, rating, updated_at) VALUES (?,?,?,?,?,?)
    ON CONFLICT(user_id, title_id) DO UPDATE SET status=excluded.status, favorite=excluded.favorite,
    rating=excluded.rating, updated_at=excluded.updated_at`).run(user.id, id, ...v);
  return { ok: true };
});

route('PUT', '/api/episodes/:id/progress', 'user', async ({ req, params: [id], user }) => {
  const b = await readJson(req);
  const e = db.prepare('SELECT e.title_id FROM episodes e JOIN titles t ON t.id = e.title_id WHERE e.id = ? AND t.published = 1').get(id);
  if (!e) fail(404, 'Épisode introuvable.');
  const done = b.done ? 1 : 0;
  transaction(() => {
    db.prepare(`INSERT INTO progress (user_id, episode_id, position, done, updated_at) VALUES (?,?,?,?,?)
      ON CONFLICT(user_id, episode_id) DO UPDATE SET position=excluded.position, done=excluded.done, updated_at=excluded.updated_at`)
      .run(user.id, id, done ? 0 : int(b.position, 0, 200000) ?? 0, done, now());
    // Le statut du titre suit ce qui a été regardé.
    const left = db.prepare(`SELECT COUNT(*) AS n FROM episodes e LEFT JOIN progress p ON p.episode_id = e.id AND p.user_id = ?
      WHERE e.title_id = ? AND COALESCE(p.done, 0) = 0`).get(user.id, e.title_id).n;
    const touched = db.prepare(`SELECT 1 FROM progress p JOIN episodes e ON e.id = p.episode_id
      WHERE p.user_id = ? AND e.title_id = ? AND (p.done = 1 OR p.position > 0)`).get(user.id, e.title_id);
    const status = left === 0 ? 'vu' : touched ? 'en_cours' : 'a_voir';
    db.prepare(`INSERT INTO tracking (user_id, title_id, status, favorite, rating, updated_at) VALUES (?,?,?,0,0,?)
      ON CONFLICT(user_id, title_id) DO UPDATE SET status=excluded.status, updated_at=excluded.updated_at`).run(user.id, e.title_id, status, now());
  });
  return { ok: true };
});

route('GET', '/api/library', 'user', ({ user }) => ({
  titles: db.prepare(`SELECT ${CARD}, k.status, k.favorite, k.rating,
      (SELECT COUNT(*) FROM episodes e WHERE e.title_id = t.id) AS total,
      (SELECT COUNT(*) FROM episodes e JOIN progress p ON p.episode_id = e.id AND p.user_id = k.user_id AND p.done = 1 WHERE e.title_id = t.id) AS seen
    FROM tracking k JOIN titles t ON t.id = k.title_id
    WHERE k.user_id = ? AND t.published = 1 AND (k.status <> '' OR k.favorite = 1) ORDER BY k.updated_at DESC`).all(user.id),
}));

route('POST', '/api/reports', 'all', async ({ req }) => {
  limit(req, 'report', 5, 3600);
  const b = await readJson(req);
  const message = text(b.message, 3000);
  const contact = text(b.contact, 200);
  if (!message || !contact) fail(400, 'Indiquez votre e-mail et votre message.');
  db.prepare('INSERT INTO reports (title, contact, message, created_at) VALUES (?,?,?,?)').run(text(b.title, 200), contact, message, now());
  return { ok: true };
});

/* Téléchargement : seulement si l'administrateur l'a autorisé pour ce titre. */
route('GET', '/api/episodes/:id/download', 'all', async ({ req, res, params: [id], query }) => {
  const e = db.prepare(`SELECT e.*, t.title, t.type, t.allow_download, t.published FROM episodes e
    JOIN titles t ON t.id = e.title_id WHERE e.id = ?`).get(id);
  if (!e || !e.published || !e.allow_download) fail(403, "Le téléchargement n'est pas autorisé pour ce titre.");
  const src = JSON.parse(e.sources)[int(query.get('source'), 0, 9) ?? 0];
  if (!src) fail(404, 'Fichier introuvable.');
  const ext = /\.(mp4|webm|m4v)(?:$|\?)/i.exec(src.url)?.[1].toLowerCase() || 'mp4';
  const base = e.type === 'serie' ? `${e.title} S${e.season}E${e.number}` : e.title;
  const name = `${base} ${src.label}.${ext}`.replace(/[^\p{L}\p{N} ._-]/gu, '').replace(/ +/g, ' ');
  const disposition = `attachment; filename="${fold(name).replace(/[^\x20-\x7e]/g, '')}"; filename*=UTF-8''${encodeURIComponent(name)}`;
  if (src.url.startsWith('/media/')) return sendFile(req, res, path.join(UPLOADS, path.basename(src.url)), { 'Content-Disposition': disposition });
  limit(req, 'download', 30, 3600);
  const ctrl = new AbortController();
  res.on('close', () => ctrl.abort());
  let up;
  try { up = await fetch(src.url, { signal: ctrl.signal }); } catch { fail(502, 'La source de la vidéo ne répond pas. Réessayez plus tard.'); }
  if (!up.ok || !up.body) fail(502, 'La source de la vidéo ne répond pas. Réessayez plus tard.');
  const headers = { 'Content-Type': 'application/octet-stream', 'Content-Disposition': disposition };
  if (up.headers.get('content-length')) headers['Content-Length'] = up.headers.get('content-length');
  res.writeHead(200, headers);
  await pipeline(Readable.fromWeb(up.body), res);
});

/* ---------- Administration ---------- */

route('GET', '/api/admin/overview', 'admin', () => ({
  titles: db.prepare(`SELECT ${CARD}, t.published, t.licence, t.featured, t.allow_download,
    (SELECT COUNT(*) FROM tracking k WHERE k.title_id = t.id AND k.status <> '') AS followers FROM titles t ORDER BY t.id DESC`).all(),
  reports: db.prepare('SELECT * FROM reports ORDER BY id DESC LIMIT 200').all(),
  users: db.prepare('SELECT COUNT(*) AS n FROM users').get().n,
}));
route('POST', '/api/admin/titles', 'admin', async ({ req }) => ({ id: saveTitle(null, parseTitle(await readJson(req))) }));
route('PUT', '/api/admin/titles/:id', 'admin', async ({ req, params: [id] }) => ({ id: saveTitle(Number(id), parseTitle(await readJson(req))) }));
route('DELETE', '/api/admin/titles/:id', 'admin', ({ params: [id] }) => {
  if (!db.prepare('DELETE FROM titles WHERE id = ?').run(id).changes) fail(404, 'Titre introuvable.');
  return { ok: true };
});
route('DELETE', '/api/admin/reports/:id', 'admin', ({ params: [id] }) => {
  db.prepare('DELETE FROM reports WHERE id = ?').run(id);
  return { ok: true };
});

/* Extensions : recherche dans une source, puis ajout au catalogue. */
const isEnabled = (id) => db.prepare('SELECT enabled FROM extensions WHERE id = ?').get(id)?.enabled !== 0;
function extension(id) {
  const ext = extensions.get(id);
  if (!ext) fail(404, 'Extension introuvable.');
  if (!isEnabled(id)) fail(400, `L'extension ${ext.name} est désactivée.`);
  return ext;
}
async function callExtension(ext, fn) {
  try { return await fn(); } catch (e) {
    console.error(`Extension ${ext.name} :`, e);
    return fail(502, `${ext.name} : ${e.message}.`);
  }
}
const installedFrom = (id) => db.prepare('SELECT url FROM extensions WHERE id = ?').get(id)?.url || '';
const attempt = async (fn) => { try { return await fn(); } catch (e) { return fail(400, `Installation impossible : ${e.message}.`); } };
// 1. On lit l'adresse et on montre le code. 2. On installe seulement si le code est resté le même.
route('POST', '/api/admin/extensions/read', 'admin', async ({ req }) => {
  const b = await readJson(req);
  return attempt(() => readSource(text(b.url, 2000)));
});
route('POST', '/api/admin/extensions/install', 'admin', async ({ req }) => {
  const b = await readJson(req);
  const src = await attempt(() => readSource(text(b.url, 2000)));
  if (src.kind !== 'extension') fail(400, 'Choisissez une extension du dépôt.');
  if (src.hash !== b.hash) fail(409, 'Le fichier a changé depuis sa lecture. Relisez-le avant de l’installer.');
  const taken = extensions.has(src.id) || fs.existsSync(path.join(EXT_DIR, `${src.id}.js`));
  if (taken && installedFrom(src.id) !== src.url) fail(409, `Une autre extension s'appelle déjà « ${src.id} ».`);
  const ext = await attempt(() => installExtension(EXT_DIR, src.id, src.code));
  extensions.set(src.id, ext);
  db.prepare('INSERT INTO extensions (id, enabled, url) VALUES (?,1,?) ON CONFLICT(id) DO UPDATE SET url = excluded.url').run(src.id, src.url);
  return { name: ext.name };
});
route('POST', '/api/admin/extensions/remove', 'admin', async ({ req }) => {
  const b = await readJson(req);
  const id = text(b.id, 60);
  if (!extensions.has(id) || !installedFrom(id)) fail(400, 'Cette extension est fournie avec le site : désactivez-la plutôt.');
  fs.rmSync(path.join(EXT_DIR, `${id}.js`), { force: true });
  extensions.delete(id);
  db.prepare('DELETE FROM extensions WHERE id = ?').run(id);
  return { ok: true };
});
route('GET', '/api/admin/extensions', 'admin', () => ({
  extensions: [...extensions].map(([id, x]) => ({ id, name: x.name, description: x.description || '', types: x.types, enabled: isEnabled(id), url: installedFrom(id) })),
}));
route('PUT', '/api/admin/extensions', 'admin', async ({ req }) => {
  const b = await readJson(req);
  if (!extensions.has(b.id)) fail(404, 'Extension introuvable.');
  db.prepare('INSERT INTO extensions (id, enabled) VALUES (?,?) ON CONFLICT(id) DO UPDATE SET enabled = excluded.enabled').run(b.id, b.enabled ? 1 : 0);
  return { ok: true };
});
route('GET', '/api/admin/discover', 'admin', async ({ query }) => {
  const id = query.get('ext');
  const ext = extension(id);
  const type = ext.types.includes(query.get('type')) ? query.get('type') : ext.types[0];
  const results = await callExtension(ext, () => ext.search({ q: text(query.get('q') || '', 100), type, page: int(query.get('page'), 1, 100) ?? 1 }));
  const added = db.prepare('SELECT id FROM titles WHERE ext_key = ?');
  return { results: results.map((r) => ({ ...r, added: added.get(`${id}:${r.id}`)?.id || 0 })) };
});
route('POST', '/api/admin/import', 'admin', async ({ req }) => {
  const b = await readJson(req);
  const ext = extension(b.ext);
  const itemId = text(b.id, 300);
  const key = `${b.ext}:${itemId}`;
  const existing = () => db.prepare('SELECT id FROM titles WHERE ext_key = ?').get(key);
  if (existing()) return existing();
  const item = await callExtension(ext, () => ext.get(itemId));
  const links = (item.links || []).slice(0, 12).map((l) => ({ label: text(l.label, 60), url: url(l.url, 'Lien') })).filter((l) => l.url);
  const parsed = parseTitle({ ...item, published: true, featured: false });
  if (existing()) return existing(); // ajouté entre-temps par un double clic
  const id = saveTitle(null, parsed);
  db.prepare('UPDATE titles SET links = ?, ext_key = ? WHERE id = ?').run(JSON.stringify(links), key, id);
  return { id };
});

const UPLOAD_TYPES = new Set(['mp4', 'webm', 'm4v', 'jpg', 'jpeg', 'png', 'webp', 'vtt', 'srt']);
route('PUT', '/api/admin/upload', 'admin', async ({ req, query }) => {
  const ext = (query.get('name') || '').split('.').pop().toLowerCase();
  if (!UPLOAD_TYPES.has(ext)) fail(400, 'Formats acceptés : MP4, WebM, JPG, PNG, WebP, VTT et SRT.');
  if (Number(req.headers['content-length'] || 0) > MAX_UPLOAD) fail(413, 'Ce fichier dépasse la taille maximale.');
  const id = crypto.randomBytes(12).toString('hex');
  const tmp = path.join(UPLOADS, `${id}.part`);
  let size = 0;
  const cap = new Transform({
    transform(c, _, cb) { size += c.length; cb(size > MAX_UPLOAD ? new HttpError(413, 'Ce fichier dépasse la taille maximale.') : null, c); },
  });
  try { await pipeline(req, cap, fs.createWriteStream(tmp)); } catch (e) { fs.rmSync(tmp, { force: true }); throw e; }
  if (ext === 'srt') { // les navigateurs ne lisent que le format VTT
    const vtt = `WEBVTT\n\n${fs.readFileSync(tmp, 'utf8').replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n')
      .replace(/(\d\d:\d\d:\d\d),(\d{3})/g, '$1.$2')}`;
    fs.writeFileSync(path.join(UPLOADS, `${id}.vtt`), vtt);
    fs.rmSync(tmp);
    return { url: `/media/${id}.vtt` };
  }
  fs.renameSync(tmp, path.join(UPLOADS, `${id}.${ext}`));
  return { url: `/media/${id}.${ext}` };
});

/* ---------- Fichiers ---------- */

const MIME = {
  html: 'text/html; charset=utf-8', js: 'text/javascript; charset=utf-8', css: 'text/css; charset=utf-8',
  json: 'application/json', webmanifest: 'application/manifest+json', svg: 'image/svg+xml', png: 'image/png',
  jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', woff: 'font/woff', mp4: 'video/mp4', m4v: 'video/mp4',
  webm: 'video/webm', vtt: 'text/vtt; charset=utf-8',
};
async function sendFile(req, res, file, extra = {}) {
  let st;
  try { st = fs.statSync(file); } catch { fail(404, 'Fichier introuvable.'); }
  if (!st.isFile()) fail(404, 'Fichier introuvable.');
  const headers = {
    'Content-Type': MIME[path.extname(file).slice(1).toLowerCase()] || 'application/octet-stream',
    'Accept-Ranges': 'bytes', 'Last-Modified': st.mtime.toUTCString(), 'Cache-Control': 'no-cache', ...extra,
  };
  let start = 0;
  let end = st.size - 1;
  let status = 200;
  const m = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || '');
  if (m && (m[1] || m[2])) {
    if (m[1]) { start = Number(m[1]); if (m[2]) end = Math.min(end, Number(m[2])); } else start = Math.max(0, st.size - Number(m[2]));
    if (start > end) { res.writeHead(416, { 'Content-Range': `bytes */${st.size}` }); return res.end(); }
    headers['Content-Range'] = `bytes ${start}-${end}/${st.size}`;
    status = 206;
  } else if (req.headers['if-modified-since'] === headers['Last-Modified']) {
    res.writeHead(304, headers);
    return res.end();
  }
  headers['Content-Length'] = Math.max(0, end - start + 1);
  res.writeHead(status, headers);
  if (req.method === 'HEAD' || !st.size) return res.end();
  await pipeline(fs.createReadStream(file, { start, end }), res);
}

/* ---------- Serveur ---------- */

const CSP = ["default-src 'self'", "img-src 'self' https: http: data:", "media-src 'self' https: http:",
  "style-src 'self' 'unsafe-inline'", "object-src 'none'", "base-uri 'none'", "frame-ancestors 'none'", "form-action 'self'"].join('; ');

const server = http.createServer(async (req, res) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Content-Security-Policy', CSP);
  try {
    const u = new URL(req.url, 'http://localhost');
    if (u.pathname.startsWith('/api/')) {
      const origin = req.headers.origin;
      if (req.method !== 'GET' && origin && new URL(origin).host !== req.headers.host) fail(403, 'Requête refusée.');
      for (const r of routes) {
        const m = r.method === req.method && r.re.exec(u.pathname);
        if (!m) continue;
        const user = currentUser(req);
        if (r.access !== 'all' && !user) fail(401, 'Connectez-vous pour continuer.');
        if (r.access === 'admin' && !user.is_admin) fail(403, 'Réservé aux administrateurs.');
        res.setHeader('Cache-Control', 'no-store');
        const out = await r.handler({ req, res, user, params: m.slice(1), query: u.searchParams });
        if (!res.headersSent) { res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify(out)); }
        return;
      }
      fail(404, 'Adresse inconnue.');
    }
    if (!['GET', 'HEAD'].includes(req.method)) fail(405, 'Méthode refusée.');
    if (/^\/media\/[\w-]+\.\w+$/.test(u.pathname)) return await sendFile(req, res, path.join(UPLOADS, path.basename(u.pathname)));
    const file = path.normalize(path.join(PUBLIC, decodeURIComponent(u.pathname)));
    if (file.startsWith(PUBLIC + path.sep) && fs.existsSync(file) && fs.statSync(file).isFile()) return await sendFile(req, res, file);
    if (path.extname(u.pathname)) fail(404, 'Fichier introuvable.');
    await sendFile(req, res, path.join(PUBLIC, 'index.html')); // les pages sont gérées par app.js
  } catch (e) {
    if (e.code === 'ERR_STREAM_PREMATURE_CLOSE' || e.name === 'AbortError') return res.destroy();
    const known = e instanceof HttpError;
    if (!known) console.error(e);
    if (res.headersSent) return res.destroy();
    res.writeHead(known ? e.status : 500, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: known ? e.message : "Une erreur s'est produite sur le serveur. Réessayez." }));
  }
});
server.requestTimeout = 0; // les envois de longues vidéos peuvent durer
await ensureAdmin();
server.listen(PORT, () => console.log(`${APP_NAME} est en ligne : http://localhost:${PORT}`));
