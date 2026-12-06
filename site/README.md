# Site « Classement padel »

Astro 7 en mode serveur (adaptateur Node) + base SQLite en **lecture seule** (better-sqlite3).
Les ~300 000 fiches joueurs sont rendues à la demande, avec un cache HTTP de quelques minutes.

## Lancer

```bash
npm install
npm run fixture                 # base de démo (historique SIMULÉ) → ../data/padel-dev.sqlite
npm run build
PADEL_DB=../data/padel-dev.sqlite npm start   # http://<ip>:4321
npm test                        # tests du module de données (base 100 % fictive)
```

Avec le vrai export du pipeline (contrat : `pipeline/CONTRAT.md` v1.1) : `npm start` lit par défaut `../pipeline/data/export/padel.sqlite`.
La base est rouverte automatiquement si le fichier est remplacé (contrôle toutes les minutes).

Docker : voir l'en-tête du `Dockerfile`.

## Variables d'environnement

| Variable | Rôle |
|---|---|
| `PADEL_DB` | chemin de la base SQLite (défaut `../pipeline/data/export/padel.sqlite`) |
| `SITE_URL` | URL publique (liens canoniques), au moment du build |
| `INDEXER_FICHES` | `1` pour autoriser l'indexation des fiches joueurs (désactivée par défaut, prudence RGPD) |
| `HOST`, `PORT` | écoute du serveur (défaut `0.0.0.0:4321` via `npm start`) |

## Organisation

- `src/lib/donnees/` : **seul** endroit qui parle à la base (interface `DepotPadel`) → migration vers Cloudflare D1 = nouvelle implémentation de cette interface.
- `src/lib/courbe.ts` : graphiques SVG maison (serveur + navigateur), sans librairie.
- `src/lib/site.ts` : adresse de contact (**`contact@EXEMPLE` à remplacer**), en-têtes de cache.

## Index

Le site s'appuie sur les index prévus par le contrat (notamment `classements(date_classement, sexe, rang)`) ;
un avertissement s'affiche au démarrage s'il manque.

## À faire

- Sitemap paginé (50 000 URL/fichier) quand l'indexation des fiches sera décidée.
- Recherche plein texte FTS5 (aujourd'hui `LIKE` sur `nom_recherche`, suffisant pour démarrer).
- Liste de blocage des retraits (côté pipeline), image de partage, JSON-LD.
