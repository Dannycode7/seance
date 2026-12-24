// Films déclarés dans le domaine public sur Internet Archive : lisibles directement sur le site.
import { getJson, plain, genres, pickVideo } from './_outils.js';

// La licence est déclarée par la personne qui envoie le film. On écarte les films récents, souvent mal déclarés.
const LAST_YEAR = 1977;
const PUBLIC_DOMAIN = /creativecommons\.org\/(licenses\/publicdomain|publicdomain\/)/;
const year = (m) => Number(/\d{4}/.exec(m.year || m.date || '')?.[0]) || null;
const image = (id) => `https://archive.org/services/img/${encodeURIComponent(id)}`;

export default {
  name: 'Internet Archive',
  description: 'Films classiques du domaine public, à regarder directement ici.',
  types: ['film'],

  async search({ q, page }) {
    const words = q.replace(/[^\p{L}\p{N} ]/gu, ' ').trim().toLowerCase();
    const p = new URLSearchParams({
      q: `collection:feature_films AND mediatype:movies AND licenseurl:*publicdomain* AND year:[1890 TO ${LAST_YEAR}] AND format:("h.264" OR "512Kb MPEG4")${words ? ` AND title:(${words})` : ''}`,
      rows: 24, page, output: 'json',
    });
    for (const f of ['identifier', 'title', 'year', 'date']) p.append('fl[]', f);
    p.append('sort[]', 'downloads desc');
    const { response } = await getJson(`https://archive.org/advancedsearch.php?${p}`);
    return (response?.docs || []).map((d) => ({ id: d.identifier, type: 'film', title: plain(d.title), year: year(d), image: image(d.identifier) }));
  },

  async get(id) {
    const { metadata: m, files = [] } = await getJson(`https://archive.org/metadata/${encodeURIComponent(id)}`);
    if (!m) throw new Error('film introuvable');
    if (!PUBLIC_DOMAIN.test(m.licenseurl || '')) throw new Error("ce film n'est pas déclaré dans le domaine public");
    if (!year(m) || year(m) > LAST_YEAR) throw new Error('film trop récent pour être sûrement dans le domaine public');
    const video = pickVideo(id, files);
    const page = `https://archive.org/details/${encodeURIComponent(id)}`;
    return {
      type: 'film', title: plain(m.title), year: year(m), synopsis: plain(m.description), image: image(id),
      genres: genres([m.subject || []].flat().flatMap((s) => s.split(/[;,]/)), true) || 'Classique',
      licence: 'Domaine public', licence_proof: page, credit: [plain(m.creator || m.director), 'Internet Archive'].filter(Boolean).join(', '),
      episodes: [video],
    };
  },
};
