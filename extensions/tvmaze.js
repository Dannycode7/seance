// Fiches de séries et liste des épisodes (TVmaze). Pas de vidéo : un lien mène au site officiel.
import { getJson, plain, genres } from './_outils.js';

const API = 'https://api.tvmaze.com';
const short = (s) => ({ id: String(s.id), type: 'serie', title: s.name, year: Number(s.premiered?.slice(0, 4)) || null, image: s.image?.medium || '' });

export default {
  name: 'TVmaze',
  description: 'Séries du monde entier avec leurs épisodes, pour les suivre. Lien vers le site officiel.',
  types: ['serie'],

  async search({ q, page }) {
    if (q) return page > 1 ? [] : (await getJson(`${API}/search/shows?q=${encodeURIComponent(q)}`)).map((r) => short(r.show));
    const shows = await getJson(`${API}/shows?page=0`);
    return shows.sort((a, b) => b.weight - a.weight || (b.rating.average || 0) - (a.rating.average || 0)).slice((page - 1) * 24, page * 24).map(short);
  },

  async get(id) {
    if (!/^\d+$/.test(id)) throw new Error('série introuvable');
    const s = await getJson(`${API}/shows/${id}?embed[]=episodes&embed[]=images`);
    const wide = s._embedded.images.find((i) => i.type === 'background')?.resolutions.original?.url;
    const seen = new Set();
    const channel = s.webChannel || s.network;
    return {
      type: 'serie', title: s.name, year: Number(s.premiered?.slice(0, 4)) || null, synopsis: plain(s.summary), genres: genres(s.genres),
      country: channel?.country?.name || '', image: wide || s.image?.original || '', watch_url: s.officialSite || s.url,
      credit: 'Fiche : TVmaze (CC BY-SA)',
      episodes: s._embedded.episodes.filter((e) => {
        const key = `${e.season}-${e.number}`;
        return e.number != null && !seen.has(key) && seen.add(key);
      }).map((e) => ({ season: e.season, number: e.number, name: e.name, duration: (e.runtime || 0) * 60 })),
    };
  },
};
