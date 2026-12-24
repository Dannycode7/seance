// Pepper & Carrot, la BD libre de David Revoy, à lire directement sur le site.
import { getJson } from './_outils.js';

const SITE = 'https://www.peppercarrot.com';
const ID = 'pepper-carrot';
const cover = `${SITE}/0_sources/ep01_Potion-of-Flight/low-res/fr_Pepper-and-Carrot_by-David-Revoy_E01.jpg`;

export default {
  name: 'Pepper & Carrot',
  description: 'BD fantastique libre de David Revoy, en français, à lire ici.',
  types: ['manga'],

  async search({ q, page }) {
    const match = 'pepper & carrot david revoy'.includes(q.trim().toLowerCase());
    return match && page === 1 ? [{ id: ID, type: 'manga', title: 'Pepper & Carrot', year: 2014, image: cover }] : [];
  },

  async get(id) {
    if (id !== ID) throw new Error('titre introuvable');
    const list = await getJson(`${SITE}/0_sources/episodes-v1.json`);
    return {
      type: 'manga', title: 'Pepper & Carrot', year: 2014, country: 'France', genres: 'Fantastique, Comédie, Aventure', image: cover,
      synopsis: 'Pepper, une jeune sorcière, vit avec son chat Carrot dans le monde magique de Hereva. Entre potions ratées, concours et rivales, rien ne se passe jamais comme prévu.',
      licence: 'Creative Commons Attribution', licence_proof: `${SITE}/fr/license/index.html`, credit: 'David Revoy, peppercarrot.com',
      episodes: list.map((e, i) => {
        const lang = e.translated_languages.includes('fr') ? 'fr' : 'en';
        const { title, credits, cover: _, ...pages } = e.pages;
        const files = [title, ...Object.keys(pages).sort((a, b) => a - b).map((k) => pages[k]), credits].filter(Boolean);
        return {
          season: 1, number: Number(/^ep(\d+)/.exec(e.name)?.[1]) || i + 1, name: e.name.replace(/^ep\d+_/, '').replace(/-s-/g, '’s ').replace(/-/g, ' '),
          pages: files.map((f) => `${SITE}/0_sources/${encodeURIComponent(e.name)}/low-res/${lang}_${encodeURIComponent(f)}`),
        };
      }),
    };
  },
};
