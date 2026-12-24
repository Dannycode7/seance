// Fonctions partagées. Les fichiers qui commencent par « _ » ne sont pas des extensions.
export async function getJson(url, options = {}) {
  let res;
  try { res = await fetch(url, { ...options, signal: AbortSignal.timeout(20_000) }); } catch { throw new Error('la source ne répond pas'); }
  if (res.status === 429) throw new Error('trop de demandes, réessayez dans une minute');
  if (!res.ok) throw new Error(`la source a répondu par une erreur (${res.status})`);
  return res.json();
}

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
export const plain = (v) => [v ?? ''].flat().join('\n')
  .replace(/<br\s*\/?>|<\/p>/gi, '\n').replace(/<[^>]*>/g, '')
  .replace(/&(?:#(\d{1,6})|(\w+));/g, (m, n, name) => (n ? String.fromCodePoint(Math.min(+n, 0x10ffff)) : ENTITIES[name] ?? m))
  .replace(/[ \t]+/g, ' ').replace(/\s*\n\s*/g, '\n').trim();

const GENRES = {
  adventure: 'Aventure', comedy: 'Comédie', drama: 'Drame', fantasy: 'Fantastique', horror: 'Horreur', mystery: 'Mystère',
  'sci-fi': 'Science-fiction', 'science-fiction': 'Science-fiction', 'science fiction': 'Science-fiction', supernatural: 'Surnaturel',
  'slice of life': 'Tranche de vie', sports: 'Sport', music: 'Musique', family: 'Famille', history: 'Histoire', war: 'Guerre',
  psychological: 'Psychologique', espionage: 'Espionnage', medical: 'Médical', legal: 'Justice', children: 'Jeunesse', nature: 'Nature',
  food: 'Cuisine', travel: 'Voyage', 'film noir': 'Film noir', western: 'Western', animation: 'Animation', action: 'Action',
  crime: 'Policier', romance: 'Romance', thriller: 'Thriller', anime: 'Anime', silent: 'Muet',
};
// strict : ignore les mots inconnus (utile quand la source donne des mots-clés libres).
export const genres = (list, strict) => [...new Set((list || []).map((g) => GENRES[g.toLowerCase().trim()] || (strict ? '' : g)).filter(Boolean))].join(', ');

// Choisit la vidéo d'une page d'Internet Archive : la plus longue, avec ses autres qualités.
const seconds = (v) => (String(v || '').includes(':') ? String(v).split(':').reduce((a, b) => a * 60 + Number(b), 0) : Number(v) || 0);
export function pickVideo(id, files) {
  const mp4 = files.filter((f) => /\.mp4$/i.test(f.name) && !f.private);
  if (!mp4.length) throw new Error("ce titre n'a pas de vidéo lisible dans un navigateur");
  const origin = (f) => (f.source === 'derivative' ? [f.original].flat()[0] : f.name);
  const longest = mp4.reduce((a, b) => (seconds(b.length) > seconds(a.length) ? b : a));
  const byHeight = new Map();
  for (const f of mp4.filter((x) => origin(x) === origin(longest))) {
    const h = Number(f.height) || 0;
    if (!byHeight.has(h) || Number(f.size) < Number(byHeight.get(h).size)) byHeight.set(h, f);
  }
  return {
    duration: seconds(longest.length),
    sources: [...byHeight].sort((a, b) => a[0] - b[0]).map(([h, f]) => ({
      label: h ? `${h}p` : 'Vidéo', url: `https://archive.org/download/${encodeURIComponent(id)}/${f.name.split('/').map(encodeURIComponent).join('/')}`,
    })),
  };
}
