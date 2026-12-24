// Films libres de Blender Studio, hébergés par video.blender.org sous licence Creative Commons Attribution.
const HOST = 'https://video.blender.org';
const FEED = `${HOST}/c/blender_open_movies/videos`;
const src = (id, ...q) => q.map((n) => ({ label: `${n}p`, url: `${HOST}/object-storage/web_videos/${id}-${n}.mp4` }));
const thumb = (id) => `${HOST}/lazy-static/thumbnails/${id}.jpg`;

const film = (title, year, genres, duration, id, q, synopsis, more = {}) => ({
  type: 'film', title, year, genres, synopsis, country: 'Pays-Bas', image: thumb(more.thumb || id),
  licence: 'Creative Commons Attribution', proof: more.proof || FEED, credit: 'Blender Foundation',
  featured: more.featured, episodes: [{ season: 1, number: 1, name: '', duration, sources: src(id, ...q) }],
});

// Les derniers de la liste apparaissent en premier dans le catalogue.
export const catalogue = [
  film('Elephants Dream', 2006, 'Animation, Science-fiction', 654, 'cccc3e60-0291-4ecc-aa56-39b2e2c7d0d5', [480, 720],
    'Deux hommes parcourent une machine immense et changeante. Le plus âgé veut en montrer les règles, le plus jeune ne voit pas la même chose que lui.',
    { proof: 'https://orange.blender.org/' }),
  film('Hero', 2018, 'Animation, Action', 237, '6c79205c-bd3a-42b5-a8a2-ce7a2a166154', [536],
    'Un court métrage d’action dessiné en 2D dans un logiciel 3D, réalisé pour montrer l’outil Grease Pencil.',
    { thumb: 'b2806123-13f5-43c7-a5da-6b263db351d3' }),
  film('Coffee Run', 2020, 'Animation, Comédie', 184, 'ff8fe61b-026f-4f07-b66b-2a790d6f6ab1', [480, 720],
    'Portée par la caféine, une femme traverse à toute vitesse les souvenirs doux et amers d’une ancienne relation.'),
  film('Wing It!', 2023, 'Animation, Comédie', 238, '1be4c93c-1fd2-498d-adc7-50126823033e', [480, 1080],
    'Un chat ingénieur et un chien impatient embarquent dans une fusée faite de bric et de broc.',
    { thumb: 'd817984e-6b27-46b9-9222-3952afd3e28c' }),
  film('Cosmos Laundromat', 2015, 'Animation, Fantastique', 730, 'f507dfdc-e73e-45a4-9778-d758cbe1ce96', [480, 720],
    'Sur une île déserte, Franck, un mouton désespéré, rencontre un vendeur étrange qui lui propose une nouvelle vie. Aborde le thème du suicide.'),
  film('Charge', 2022, 'Animation, Science-fiction, Action', 263, '70528f27-fd51-479f-8146-abb5a7a81fff', [720, 1080],
    'Dans un monde épuisé, un vieil homme s’introduit dans une usine de batteries gardée par des machines.',
    { thumb: '0dd54e62-2ae7-4db9-8144-4da805fbe4ba' }),
  film('Big Buck Bunny', 2008, 'Animation, Comédie', 596, 'bf1f3fb5-b119-4f9f-9930-8e20e892b898', [480, 720],
    'Un gros lapin paisible voit sa journée gâchée par trois rongeurs moqueurs. Il prépare une revanche soignée.',
    { proof: 'https://peach.blender.org/download/' }),
  film('Tears of Steel', 2012, 'Science-fiction', 734, '8533ea43-4271-4a57-9694-e9d0b35e1aa1', [480, 720],
    'À Amsterdam, des guerriers et des scientifiques rejouent un moment du passé pour tenter de sauver le monde de robots destructeurs.',
    { proof: 'https://mango.blender.org/download/' }),
  film('Sprite Fright', 2021, 'Animation, Comédie, Horreur', 630, 'a69d68a5-a0e0-4a80-9d66-49f093c97aaf', [720],
    'Des adolescents bruyants salissent une forêt. Les petits lutins qui y vivent sont moins gentils qu’ils n’en ont l’air.',
    { thumb: '2d32ff36-a56a-4493-872b-5dea70fc59ae' }),
  {
    type: 'serie', title: 'Caminandes', year: 2013, genres: 'Animation, Comédie', country: 'Pays-Bas',
    synopsis: 'En Patagonie, Koro le lama veut simplement manger. Une clôture électrique puis un manchot têtu compliquent beaucoup les choses.',
    image: thumb('23f3ef79-15dc-44c5-aa45-cf92e78a4509'), licence: 'Creative Commons Attribution', proof: FEED, credit: 'Blender Foundation',
    episodes: [
      { season: 1, number: 2, name: 'Gran Dillama', duration: 146, sources: src('fb70d459-48d2-4db5-adba-813c84f9200a', 480, 720) },
      { season: 1, number: 3, name: 'Llamigos', duration: 150, sources: src('23f3ef79-15dc-44c5-aa45-cf92e78a4509', 240, 480, 720, 1080) },
    ],
  },
  film('Spring', 2019, 'Animation, Fantastique', 464, '3d95fb3d-c866-42c8-9db1-fe82f48ccb95', [480, 720],
    'Une jeune bergère et son chien affrontent d’anciens esprits pour que le printemps revienne dans leur vallée.'),
  film('Sintel', 2010, 'Animation, Fantastique, Aventure', 888, '0eb052d0-fd51-43e6-aa33-ecdbf77a5d40', [480, 720],
    'Sintel a recueilli un bébé dragon blessé. Quand on le lui enlève, elle part le chercher à travers le monde, sans mesurer le temps qui passe.',
    { featured: true, proof: 'https://durian.blender.org/sharing/' }),
];
