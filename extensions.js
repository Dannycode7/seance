// Charge les extensions du dossier « extensions ». Chaque fichier .js y décrit une source de titres.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { pathToFileURL } from 'node:url';

const TYPES = ['film', 'serie', 'manga'];
const MAX_SIZE = 500_000;
export const hash = (code) => crypto.createHash('sha256').update(code).digest('hex');

async function loadFile(file) {
  // L'empreinte dans l'adresse force Node.js à relire un fichier mis à jour.
  const ext = (await import(`${pathToFileURL(file)}?v=${hash(fs.readFileSync(file))}`)).default;
  if (!ext?.name || !Array.isArray(ext.types) || !ext.types.length || !ext.types.every((t) => TYPES.includes(t))
    || typeof ext.search !== 'function' || typeof ext.get !== 'function') throw new Error('il manque name, types, search ou get');
  return ext;
}

function checkUrl(v) {
  let u;
  try { u = new URL(v); } catch { throw new Error("l'adresse n'est pas valide"); }
  if (u.protocol !== 'https:' && !(u.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(u.hostname))) throw new Error("l'adresse doit commencer par https://");
  return u;
}

// Lit une adresse : un dépôt (JSON) donne une liste d'extensions, un fichier .js donne son code.
export async function readSource(address) {
  const u = checkUrl(address);
  if (u.pathname.endsWith('.cs3')) throw new Error('les fichiers .cs3 de CloudStream ne marchent que sur Android');
  let res;
  let body;
  try {
    res = await fetch(u, { signal: AbortSignal.timeout(20_000) });
    checkUrl(res.url);
    const chunks = [];
    let size = 0;
    for await (const c of res.body || []) {
      size += c.length;
      if (size > MAX_SIZE) throw new Error('trop gros');
      chunks.push(c);
    }
    body = Buffer.concat(chunks).toString('utf8');
  } catch { throw new Error("l'adresse ne répond pas ou le fichier est trop gros"); }
  if (!res.ok) throw new Error(`l'adresse a répondu par une erreur (${res.status})`);
  if (u.pathname.endsWith('.js')) {
    const id = path.basename(u.pathname, '.js').toLowerCase();
    if (!/^[a-z0-9][\w-]{0,59}$/.test(id)) throw new Error("le nom du fichier n'est pas valide");
    return { kind: 'extension', id, url: u.href, code: body, hash: hash(body) };
  }
  let repo;
  try { repo = JSON.parse(body); } catch { throw new Error("ce n'est ni un dépôt (JSON) ni un fichier .js"); }
  if (!Array.isArray(repo?.extensions)) throw new Error("ce dépôt n'a pas de liste « extensions »");
  const list = repo.extensions.slice(0, 200).filter((x) => typeof x?.url === 'string').map((x) => ({
    name: String(x.name || x.url).slice(0, 100), description: String(x.description || '').slice(0, 300), url: checkUrl(new URL(x.url, res.url)).href,
  }));
  return { kind: 'repo', name: String(repo.name || u.hostname).slice(0, 100), extensions: list };
}

// Écrit le fichier, le charge, et remet l'ancien si le nouveau ne fonctionne pas.
export async function installExtension(dir, id, code) {
  const file = path.join(dir, `${id}.js`);
  const old = fs.existsSync(file) ? fs.readFileSync(file) : null;
  fs.writeFileSync(file, code);
  try { return await loadFile(file); } catch (e) {
    if (old) fs.writeFileSync(file, old); else fs.rmSync(file);
    throw new Error(`extension refusée, ${e.message}`);
  }
}

export async function loadExtensions(dir) {
  const found = new Map();
  if (!fs.existsSync(dir)) return found;
  for (const file of fs.readdirSync(dir).filter((f) => /^[a-z0-9][\w-]*\.js$/i.test(f)).sort()) {
    const id = file.slice(0, -3);
    try {
      found.set(id, await loadFile(path.join(dir, file)));
    } catch (e) { console.error(`Extension ${file} ignorée : ${e.message}`); }
  }
  return found;
}
