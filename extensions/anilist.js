// Fiches de mangas et d'animes (AniList). Pas de scan ni de vidéo : liens vers les plateformes officielles.
import { getJson, plain, genres } from './_outils.js';

const FIELDS = `id type format title { romaji english } startDate { year } description genres countryOfOrigin episodes duration
  nextAiringEpisode { episode } siteUrl coverImage { extraLarge large } externalLinks { site url type language }`;
const COUNTRIES = { JP: 'Japon', KR: 'Corée du Sud', CN: 'Chine', TW: 'Taïwan' };
const known = new Map(); // évite de redemander une fiche déjà reçue pendant la recherche

async function ask(query, variables) {
  const { data } = await getJson('https://graphql.anilist.co', {
    method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify({ query, variables }),
  });
  return data;
}
const typeOf = (m) => (m.type === 'MANGA' ? 'manga' : m.format === 'MOVIE' ? 'film' : 'serie');
const nameOf = (m) => m.title.english || m.title.romaji;

export default {
  name: 'AniList',
  description: 'Mangas, animes et films d’animation japonais. Liens vers les plateformes officielles pour lire ou regarder.',
  types: ['manga', 'serie', 'film'],

  async search({ q, type, page }) {
    const formats = { manga: ['MANGA', 'ONE_SHOT'], serie: ['TV', 'TV_SHORT', 'ONA', 'OVA'], film: ['MOVIE'] }[type];
    const { Page } = await ask(`query ($q: String, $page: Int, $type: MediaType, $formats: [MediaFormat], $sort: [MediaSort]) {
      Page(page: $page, perPage: 24) { media(search: $q, type: $type, format_in: $formats, sort: $sort, isAdult: false) { ${FIELDS} } } }`,
    { q: q || undefined, page, type: type === 'manga' ? 'MANGA' : 'ANIME', formats, sort: q ? ['SEARCH_MATCH'] : ['POPULARITY_DESC'] });
    if (known.size > 1000) known.clear();
    return Page.media.map((m) => {
      known.set(String(m.id), m);
      return { id: String(m.id), type: typeOf(m), title: nameOf(m), year: m.startDate.year, image: m.coverImage.large };
    });
  },

  async get(id) {
    if (!/^\d+$/.test(id)) throw new Error('titre introuvable');
    const m = known.get(id) || (await ask(`query ($id: Int) { Media(id: $id, isAdult: false) { ${FIELDS} } }`, { id: Number(id) })).Media;
    const type = typeOf(m);
    // Liens officiels : le français d'abord, puis l'anglais, puis ceux sans langue précisée.
    const order = ['French', 'English', null];
    const links = m.externalLinks.filter((l) => l.type === 'STREAMING' && l.url && order.includes(l.language))
      .sort((a, b) => order.indexOf(a.language) - order.indexOf(b.language))
      .map((l) => ({ label: l.site + ({ French: ' (français)', English: ' (anglais)' }[l.language] || ''), url: l.url }))
      .filter((l, i, list) => list.findIndex((x) => x.label === l.label) === i);
    const count = type === 'serie' ? Math.min(2000, m.episodes || (m.nextAiringEpisode?.episode || 1) - 1) : type === 'film' ? 1 : 0;
    return {
      type, title: nameOf(m), year: m.startDate.year, synopsis: plain(m.description), country: COUNTRIES[m.countryOfOrigin] || '',
      genres: genres([...(type === 'manga' ? [] : ['Anime']), ...m.genres]), image: m.coverImage.extraLarge, credit: 'Fiche : AniList',
      watch_url: links.length ? '' : m.siteUrl, links,
      episodes: Array.from({ length: count }, (_, i) => ({ season: 1, number: i + 1, name: '', duration: (m.duration || 0) * 60 })),
    };
  },
};
