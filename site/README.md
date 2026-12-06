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

## Version de test sur Cloudflare (non référencée)

Même code, autre cible : Cloudflare Workers + base **D1** (`CIBLE=cloudflare`, cf. `astro.config.mjs` et `wrangler.jsonc`).
En version de test (`SITE_TEST=1`, activé d'office sur Cloudflare) : `<meta name="robots" content="noindex, nofollow">`
sur toutes les pages, en-tête `X-Robots-Tag` sur toutes les réponses (y compris fichiers statiques via `_headers`),
`robots.txt` = `Disallow: /`, pas de sitemap, bandeau « Version de test ».

```bash
bash scripts/deploy-test.sh            # export → build → base D1 → import → déploiement (worker data-padel-test)
bash scripts/deploy-test.sh --local    # même chose sans Cloudflare : D1 locale + aperçu sur :4321
```

Identifiants : `/root/.claude/dotfiles/cloudflare-padel.env` (`CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`), jamais dans le dépôt.
Import : `scripts/d1-sql.mjs` découpe l'export en fichiers SQL (requêtes ≤ 90 Ko, fichiers ≤ 40 Mo), tables supprimées
puis recréées à chaque import. Limites D1 gratuit : **500 Mo par base**, 5 millions de lignes lues par jour
(la recherche par nom parcourt toute la table joueurs) → `D1_DEPUIS=AAAA-MM-JJ` pour n'importer que les classements récents.

## Variables d'environnement

| Variable | Rôle |
|---|---|
| `PADEL_DB` | chemin de la base SQLite (défaut `../pipeline/data/export/padel.sqlite`) |
| `SITE_URL` | URL publique (liens canoniques), au moment du build |
| `INDEXER_FICHES` | `1` pour autoriser l'indexation des fiches joueurs (désactivée par défaut, prudence RGPD) |
| `CIBLE` | `node` (défaut) ou `cloudflare`, au moment du build |
| `SITE_TEST` | `1` = version de test non référencée (défaut sur Cloudflare ; `0` pour la désactiver) |
| `HOST`, `PORT` | écoute du serveur (défaut `0.0.0.0:4321` via `npm start`) |

## Organisation

- `src/lib/donnees/` : **seul** endroit qui parle à la base (interface `DepotPadel`). Requêtes communes dans `requetes.ts` ; moteur `sqlite.ts` (Node) ou `d1.ts` (Cloudflare), choisi au build (`node.ts` / `cloudflare.ts`, alias `donnees-source`).
- `src/lib/courbe.ts` : graphiques SVG maison (serveur + navigateur), sans librairie.
- `src/lib/site.ts` : adresse de contact (**`contact@EXEMPLE` à remplacer**), en-têtes de cache.

## Index

Le site s'appuie sur les index prévus par le contrat (notamment `classements(date_classement, sexe, rang)`) ;
un avertissement s'affiche au démarrage s'il manque.

## À faire

- Sitemap paginé (50 000 URL/fichier) quand l'indexation des fiches sera décidée.
- Recherche plein texte FTS5 (aujourd'hui `LIKE` sur `nom_recherche`, suffisant pour démarrer).
- Liste de blocage des retraits (côté pipeline), image de partage, JSON-LD.
