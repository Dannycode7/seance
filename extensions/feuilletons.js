// Feuilletons et séries de cinéma du domaine public, choisis un par un et hébergés par Internet Archive.
import { getJson, plain, pickVideo } from './_outils.js';

const SHOWS = [
  { id: 'les-vampires', title: 'Les Vampires', year: 1915, country: 'France', genres: 'Policier, Muet', credit: 'Louis Feuillade', find: 'identifier:lesVampires1915Episode*',
    synopsis: 'Le journaliste Philippe Guérande traque les Vampires, une bande de criminels qui terrorise Paris, et la mystérieuse Irma Vep.' },
  { id: 'phantom-empire', title: 'The Phantom Empire', year: 1935, country: 'États-Unis', genres: 'Science-fiction, Western', credit: 'Mascot Pictures', find: 'identifier:phantom_empire_*chapter_*',
    synopsis: 'Un cow-boy chanteur découvre sous son ranch Murania, une cité souterraine très avancée. En anglais.' },
  { id: 'chandu', title: 'The Return of Chandu', year: 1934, country: 'États-Unis', genres: 'Aventure, Fantastique', credit: 'Principal Pictures', find: 'identifier:the_return_of_chandu_chapter_*',
    synopsis: 'Le magicien Chandu, joué par Bela Lugosi, protège une princesse égyptienne menacée par une secte. En anglais.' },
  { id: 'hurricane-express', title: 'The Hurricane Express', year: 1932, country: 'États-Unis', genres: 'Action, Policier', credit: 'Mascot Pictures', find: 'identifier:MovieSerial-TheHurricaneExpress1932Chapter*',
    synopsis: 'Un pilote, joué par John Wayne, recherche le saboteur masqué responsable de la mort de son père. En anglais.' },
  { id: 'burn-em-up-barnes', title: "Burn 'Em Up Barnes", year: 1934, country: 'États-Unis', genres: 'Action', credit: 'Mascot Pictures', find: 'identifier:burn_em_up_barnes_*',
    synopsis: 'Un pilote de course aide une jeune femme à sauver son entreprise de transport convoitée par des escrocs. En anglais.' },
];

async function chapters(show) {
  const p = new URLSearchParams({ q: `mediatype:movies AND ${show.find}`, rows: 50, output: 'json' });
  for (const f of ['identifier', 'title']) p.append('fl[]', f);
  const { response } = await getJson(`https://archive.org/advancedsearch.php?${p}`);
  const found = new Map();
  for (const d of response?.docs || []) {
    const m = /(?:chapter|episode)\s*(\d+)\W*(.*)$/i.exec(plain(d.title));
    if (m && !found.has(Number(m[1]))) found.set(Number(m[1]), { id: d.identifier, number: Number(m[1]), name: m[2] });
  }
  return [...found.values()].sort((a, b) => a.number - b.number);
}
const image = (s) => `https://archive.org/services/img/${s}`;
const COVERS = { 'les-vampires': 'lesVampires1915Episode1-theSeveredHead', 'phantom-empire': 'phantom_empire_chapter_1', chandu: 'the_return_of_chandu_chapter_1',
  'hurricane-express': 'MovieSerial-TheHurricaneExpress1932Chapter01TheWrecker', 'burn-em-up-barnes': 'burn_em_up_barnes_1' };

export default {
  name: 'Feuilletons du domaine public',
  description: 'Séries de cinéma en épisodes (1915-1935), à regarder directement ici.',
  types: ['serie'],

  async search({ q, page }) {
    const words = q.trim().toLowerCase();
    return page > 1 ? [] : SHOWS.filter((s) => `${s.title} ${s.genres} ${s.credit}`.toLowerCase().includes(words))
      .map((s) => ({ id: s.id, type: 'serie', title: s.title, year: s.year, image: image(COVERS[s.id]) }));
  },

  async get(id) {
    const show = SHOWS.find((s) => s.id === id);
    if (!show) throw new Error('série introuvable');
    const list = await chapters(show);
    const episodes = (await Promise.all(list.map(async (c) => {
      try {
        const { files = [] } = await getJson(`https://archive.org/metadata/${encodeURIComponent(c.id)}`);
        return { season: 1, number: c.number, name: c.name, ...pickVideo(c.id, files) };
      } catch { return null; } // un épisode absent ne bloque pas les autres
    }))).filter(Boolean);
    if (!episodes.length) throw new Error('aucun épisode disponible pour le moment');
    const { find, id: _, ...info } = show;
    return { ...info, type: 'serie', image: image(COVERS[id]), credit: `${show.credit}, Internet Archive`, licence: 'Domaine public',
      licence_proof: `https://archive.org/details/${list[0].id}`, episodes };
  },
};
