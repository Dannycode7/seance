// Courts métrages libres de Blender Studio, sur son serveur PeerTube. La recherche PeerTube générale est évitée :
// beaucoup d'œuvres protégées y sont étiquetées « libres » à tort.
import { getJson, plain } from './_outils.js';

const LICENCES = { 1: 'Creative Commons Attribution', 2: 'Creative Commons Attribution, partage à l’identique', 7: 'Domaine public' };
const SERVERS = {
  'video.blender.org': { path: '/api/v1/video-channels/blender_open_movies/videos', genres: 'Animation' },
};

export default {
  name: 'Blender Studio',
  description: 'Courts métrages d’animation libres, à regarder directement ici.',
  types: ['film'],

  async search({ q, page }) {
    const lists = await Promise.all(Object.entries(SERVERS).map(async ([host, s]) => {
      const p = new URLSearchParams({ ...s.params, count: 100, start: 0, sort: '-views', nsfw: 'false' });
      for (const l of Object.keys(LICENCES)) p.append('licenceOneOf', l);
      try {
        const { data } = await getJson(`https://${host}${s.path}?${p}`);
        return data.filter((v) => v.duration >= (s.min || 60) && LICENCES[v.licence?.id]).map((v) => ({
          id: `${host}/${v.uuid}`, type: 'film', title: plain(v.name), year: Number((v.originallyPublishedAt || v.publishedAt)?.slice(0, 4)) || null,
          image: v.previewPath ? `https://${host}${v.previewPath}` : '',
        }));
      } catch (e) { return e; }
    }));
    if (lists.every((l) => l instanceof Error)) throw lists[0];
    const words = q.trim().toLowerCase();
    return lists.filter(Array.isArray).flat().filter((v) => v.title.toLowerCase().includes(words)).slice((page - 1) * 24, page * 24);
  },

  async get(id) {
    const [host, uuid] = id.split('/');
    if (!Object.hasOwn(SERVERS, host) || !/^[\w-]+$/.test(uuid || '')) throw new Error('vidéo introuvable');
    const v = await getJson(`https://${host}/api/v1/videos/${uuid}`);
    if (!LICENCES[v.licence?.id]) throw new Error("cette vidéo n'a pas de licence libre");
    const files = [...(v.files || []), ...(v.streamingPlaylists || []).flatMap((p) => p.files)]
      .filter((f) => f.resolution.id > 0 && f.hasAudio !== false && f.hasVideo !== false && /\.(mp4|webm)$/i.test(f.fileUrl));
    const sources = new Map(files.map((f) => [f.resolution.id, { label: `${f.resolution.id}p`, url: f.fileUrl }]));
    if (!sources.size) throw new Error("cette vidéo n'est pas lisible ici");
    return {
      type: 'film', title: plain(v.name), year: Number((v.originallyPublishedAt || v.publishedAt)?.slice(0, 4)) || null, synopsis: plain(v.description),
      genres: SERVERS[host].genres, image: v.previewPath ? `https://${host}${v.previewPath}` : '', licence: LICENCES[v.licence.id],
      licence_proof: `https://${host}/w/${uuid}`, credit: `${v.channel.displayName}, ${host}`,
      episodes: [{ duration: v.duration, sources: [...sources].sort((a, b) => a[0] - b[0]).map(([, s]) => s) }],
    };
  },
};
