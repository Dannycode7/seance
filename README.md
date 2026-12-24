# Séance

Votre cinémathèque personnelle : regardez des films, des séries et des BD libres, et suivez tout ce que vous voyez ou lisez.
Séance s'installe sur votre ordinateur et ne demande aucun paquet, seulement Node.js.

![Page d'accueil de Séance](docs/accueil.jpg)

## Ce que fait Séance

- **Regarder** des films et des séries libres, avec choix de la qualité, sous-titres et reprise de la lecture.
- **Lire** des BD chapitre par chapitre.
- **Suivre** vos titres : à voir, en cours, vus, favoris et notes.
- **Ajouter** des titres depuis plusieurs sources gratuites, grâce aux extensions.
- **Gérer** votre propre catalogue : envoi de vos vidéos, sous-titres, brouillons.

| Fiche d'une BD | Lecteur |
| --- | --- |
| ![Fiche avec la liste des chapitres](docs/bd.jpg) | ![Lecteur de BD](docs/lecteur.jpg) |

## Installation

Il faut [Node.js](https://nodejs.org) 22.13 ou plus récent.

1. Téléchargez le projet (bouton **Code**, puis **Download ZIP**) et décompressez-le, ou clonez-le avec Git.
2. Dans le dossier du projet, lancez `npm start`. Sous Windows, vous pouvez aussi double-cliquer sur `demarrer.bat`.
3. Notez l'e-mail et le mot de passe administrateur affichés au premier démarrage : ils ne seront plus montrés.
4. Ouvrez <http://localhost:3000> et connectez-vous.
5. Changez le mot de passe dans **Mon compte**.

## Remplir le catalogue

Ouvrez **Extensions** dans le menu, puis **Trouver des titres** à côté d'une source. Cliquez sur **Ajouter**, ou sur **Tout ajouter**.

![Page des extensions](docs/extensions.jpg)

| Extension | Contenu | Où regarder ou lire |
| --- | --- | --- |
| Internet Archive | Films classiques déclarés dans le domaine public | Dans Séance |
| Feuilletons du domaine public | 5 séries de 1915 à 1935, dont *Les Vampires* de Louis Feuillade | Dans Séance |
| Blender Studio | Courts métrages d'animation libres | Dans Séance |
| Pepper & Carrot | La BD libre de David Revoy, en français | Dans Séance |
| AniList | Fiches de mangas et d'animes | Liens vers les plateformes officielles |
| TVmaze | Fiches de séries et liste des épisodes | Lien vers le site officiel |

AniList et TVmaze servent au suivi : ils ne donnent pas de vidéo, et les plateformes indiquées peuvent être payantes. Leurs résumés sont en anglais.

### Installer une autre extension

Dans **Extensions**, collez l'adresse d'un fichier `.js` ou d'un dépôt `.json`. Le code s'affiche avant l'installation, et aucun redémarrage n'est nécessaire.

> **Attention :** une extension s'exécute sur votre machine et peut accéder à vos fichiers. N'installez que celles dont vous connaissez l'auteur.

Les extensions CloudStream (`.cs3`) sont faites pour Android et ne fonctionnent pas ici.

### Créer une extension

Ajoutez un fichier dans `extensions/`, puis redémarrez Séance :

```js
export default {
  name: 'Ma source',
  description: 'Ce que propose la source.',
  types: ['film'], // film, serie ou manga

  // Page de résultats. q est vide quand on affiche les titres populaires.
  async search({ q, type, page }) {
    return [{ id: '1', type: 'film', title: 'Titre', year: 2020, image: 'https://exemple.org/affiche.jpg' }];
  },

  // Fiche complète d'un titre.
  async get(id) {
    return {
      type: 'film', title: 'Titre', year: 2020, synopsis: '…', genres: 'Drame',
      licence: 'Domaine public', licence_proof: 'https://exemple.org/licence',
      episodes: [{ duration: 5400, sources: [{ label: '720p', url: 'https://exemple.org/film.mp4' }] }],
    };
  },
};
```

Une série liste ses épisodes avec `season`, `number` et `name`. Une BD remplace `sources` par `pages`, la liste des adresses de ses images.
Une vidéo ou une BD doit avoir une licence et une preuve des droits pour être publiée.

Pour partager plusieurs extensions, mettez en ligne un dépôt :

```json
{ "name": "Mon dépôt", "extensions": [{ "name": "Ma source", "description": "…", "url": "ma-source.js" }] }
```

## Réglages

Ils se font par variables d'environnement, par exemple `PORT=8080 npm start`.

| Nom | Rôle | Valeur par défaut |
| --- | --- | --- |
| `APP_NAME` | Nom affiché | Séance |
| `PORT` | Port du serveur | 3000 |
| `DATA_DIR` | Dossier de la base et des fichiers envoyés | `data` |
| `ADMIN_EMAIL`, `ADMIN_PASSWORD` | Compte administrateur du premier démarrage | créé automatiquement |
| `MAX_UPLOAD_MB` | Taille maximale d'un fichier envoyé | 4096 |
| `HTTPS=1` | Cookies sécurisés, à activer derrière du HTTPS | désactivé |
| `TRUST_PROXY=1` | À activer derrière un proxy (Nginx, Caddy) | désactivé |

## Vos données

Tout est dans le dossier `data` : comptes, suivi et fichiers envoyés. Il n'est jamais envoyé sur GitHub. Pour le sauvegarder, arrêtez Séance puis copiez-le.

Le serveur accepte les connexions des autres appareils de votre réseau, et toute personne qui l'atteint peut créer un compte.
Pour une utilisation sur Internet, placez-le derrière un proxy HTTPS.

## Organisation du code

| Fichier | Rôle |
| --- | --- |
| `server.js` | Serveur, comptes, API, envoi et lecture des fichiers |
| `db.js` | Base SQLite et ses mises à jour |
| `extensions.js` | Chargement et installation des extensions |
| `extensions/` | Une source par fichier |
| `seed.js` | Films libres présents au premier démarrage |
| `public/` | Interface, sans framework |

## Droits et crédits

Séance n'héberge aucune œuvre : les vidéos et les images viennent de leurs sources. Sur Internet Archive, la licence est déclarée par la personne qui envoie le film, et le domaine public varie selon les pays : vérifiez avant toute diffusion publique.

- Films de Blender Foundation et Blender Studio : Creative Commons Attribution.
- *Pepper & Carrot* de David Revoy, [peppercarrot.com](https://www.peppercarrot.com) : Creative Commons Attribution 4.0. Visible dans les captures ci-dessus.
- Données : [AniList](https://anilist.co), [TVmaze](https://www.tvmaze.com) (CC BY-SA), [Internet Archive](https://archive.org).
- Police Fira Sans : SIL Open Font License, texte dans `public/fonts`.
