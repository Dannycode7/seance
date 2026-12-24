import { DatabaseSync } from 'node:sqlite';
import { catalogue } from './seed.js';

export function openDb(file) {
  const db = new DatabaseSync(file);
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA foreign_keys = ON;
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY, email TEXT NOT NULL UNIQUE, name TEXT NOT NULL, password TEXT NOT NULL,
      is_admin INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS sessions (
      token TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, expires_at INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS titles (
      id INTEGER PRIMARY KEY, type TEXT NOT NULL, title TEXT NOT NULL, year INTEGER, synopsis TEXT NOT NULL,
      genres TEXT NOT NULL, country TEXT NOT NULL, image TEXT NOT NULL, watch_url TEXT NOT NULL,
      licence TEXT NOT NULL, licence_proof TEXT NOT NULL, credit TEXT NOT NULL,
      allow_download INTEGER NOT NULL, published INTEGER NOT NULL, featured INTEGER NOT NULL, created_at INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS episodes (
      id INTEGER PRIMARY KEY, title_id INTEGER NOT NULL REFERENCES titles(id) ON DELETE CASCADE,
      season INTEGER NOT NULL, number INTEGER NOT NULL, name TEXT NOT NULL, duration INTEGER NOT NULL,
      sources TEXT NOT NULL, subtitles TEXT NOT NULL);
    CREATE INDEX IF NOT EXISTS episodes_title ON episodes(title_id);
    CREATE TABLE IF NOT EXISTS tracking (
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      title_id INTEGER NOT NULL REFERENCES titles(id) ON DELETE CASCADE,
      status TEXT NOT NULL, favorite INTEGER NOT NULL, rating INTEGER NOT NULL, updated_at INTEGER NOT NULL,
      PRIMARY KEY (user_id, title_id));
    CREATE TABLE IF NOT EXISTS progress (
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      episode_id INTEGER NOT NULL REFERENCES episodes(id) ON DELETE CASCADE,
      position INTEGER NOT NULL, done INTEGER NOT NULL, updated_at INTEGER NOT NULL,
      PRIMARY KEY (user_id, episode_id));
    CREATE TABLE IF NOT EXISTS reports (
      id INTEGER PRIMARY KEY, title TEXT NOT NULL, contact TEXT NOT NULL, message TEXT NOT NULL, created_at INTEGER NOT NULL);
  `);
  // Colonnes et table des extensions, ajoutées aussi aux bases déjà créées.
  const cols = db.prepare('PRAGMA table_info(titles)').all().map((c) => c.name);
  if (!cols.includes('links')) db.exec("ALTER TABLE titles ADD COLUMN links TEXT NOT NULL DEFAULT '[]'");
  if (!cols.includes('ext_key')) db.exec('ALTER TABLE titles ADD COLUMN ext_key TEXT');
  db.exec(`CREATE UNIQUE INDEX IF NOT EXISTS titles_ext ON titles(ext_key);
    CREATE TABLE IF NOT EXISTS extensions (id TEXT PRIMARY KEY, enabled INTEGER NOT NULL);`);
  if (!db.prepare('PRAGMA table_info(episodes)').all().some((c) => c.name === 'pages')) {
    db.exec("ALTER TABLE episodes ADD COLUMN pages TEXT NOT NULL DEFAULT '[]'"); // images d'un chapitre de BD ou de manga
  }
  if (!db.prepare('PRAGMA table_info(extensions)').all().some((c) => c.name === 'url')) {
    db.exec("ALTER TABLE extensions ADD COLUMN url TEXT NOT NULL DEFAULT ''"); // adresse d'installation, vide si fournie avec le site
  }
  // Premier démarrage : on ajoute les films libres.
  if (db.prepare('PRAGMA user_version').get().user_version === 0) {
    const t = db.prepare(`INSERT INTO titles (type, title, year, synopsis, genres, country, image, watch_url, licence,
      licence_proof, credit, allow_download, published, featured, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,1,1,?,?)`);
    const e = db.prepare("INSERT INTO episodes (title_id, season, number, name, duration, sources, subtitles) VALUES (?,?,?,?,?,?,'[]')");
    for (const c of catalogue) {
      const id = t.run(c.type, c.title, c.year, c.synopsis, c.genres, c.country, c.image, '', c.licence, c.proof, c.credit,
        c.featured ? 1 : 0, Math.floor(Date.now() / 1000)).lastInsertRowid;
      for (const x of c.episodes) e.run(id, x.season, x.number, x.name, x.duration, JSON.stringify(x.sources));
    }
    db.exec('PRAGMA user_version = 1');
  }
  return db;
}
