# Contrat de données : `data/export/padel.sqlite`

Fichier produit par `uv run padel exporter` (dans `pipeline/`), lu par le site.
Chemin : `/DATA/Projets/Padel/data-padel/pipeline/data/export/padel.sqlite` (hors git).
Le fichier est remplacé d'un coup (écriture dans `.tmp` puis renommage) : jamais à moitié écrit.

**Version du contrat : 1.1** (stockée dans la table `meta`, clé `version_contrat`).

## Règles de publication (appliquées à TOUTES les tables)

- Aucun joueur « Joueur anonyme » (opposition à la diffusion ; dans l'API : `nom` et `prenom` à null). Un joueur anonyme **à au moins une date** est exclu entièrement.
- Aucun mineur : joueur exclu entièrement si son `age_sportif` à sa **dernière apparition** est `< 18` ou inconnu.
- Aucun téléphone ni e-mail (l'API classement n'en fournit pas ; l'export refuse toute colonne de ce type).
- Seuls les classements **complets** (toutes les pages téléchargées) sont exportés.

Des contrôles bloquants vérifient ces règles avant de publier le fichier.

## Tables

### `joueurs` — une ligne par joueur, valeurs de sa dernière apparition

| Colonne | Type | Sens |
|---|---|---|
| `id_crm` | INTEGER PK | Identifiant FFT stable (`idCrm` de l'API) |
| `slug` | TEXT UNIQUE | `prenom-nom-idcrm`, minuscules ASCII sans accents (ex. `dylan-guichard-9271826837`) |
| `nom`, `prenom` | TEXT | Tels que fournis par la FFT (nom en majuscules en général) |
| `sexe` | TEXT | `'H'` ou `'F'` |
| `nationalite` | TEXT | Code pays (FRA, ESP…) |
| `club`, `ligue`, `comite` | TEXT | |
| `age_sportif` | INTEGER | Toujours ≥ 18 |
| `rang` | INTEGER | Rang à la dernière apparition (ex-aequo possibles) |
| `points` | REAL | Points FFT (0 pour certains assimilés) |
| `nb_tournois` | INTEGER | |
| `meilleur_rang` | INTEGER | Meilleur rang historique (selon la FFT) |
| `assimile` | INTEGER | 0/1 : classement assimilé (FIP, A1, tennis…) |
| `date_premier_classement` | TEXT | ISO `AAAA-MM-JJ` |
| `date_dernier_classement` | TEXT | ISO `AAAA-MM-JJ` (si < dernière date du sexe : joueur sorti du classement) |
| `licence` | TEXT NULL | Toujours NULL pour l'instant (l'API ne donne pas le n° de licence) |
| `nom_recherche` | TEXT | `"prenom nom"` en minuscules sans accents, ponctuation → espace (ex. `jean pierre dupont`) |

### `classements` — historique, une ligne par joueur et par date

| Colonne | Type | Sens |
|---|---|---|
| `id_crm` | INTEGER | → `joueurs.id_crm` |
| `date_classement` | TEXT | ISO `AAAA-MM-JJ` |
| `sexe` | TEXT | `'H'`/`'F'` (**ajout v1.1**, voir plus bas) |
| `rang`, `points`, `nb_tournois`, `evolution` | | `evolution` = variation de rang vs mois précédent selon la FFT (NULL si nouveau ; positif = progression) |
| `club`, `ligue` | TEXT | Tels qu'à cette date dans l'API |

PRIMARY KEY (`id_crm`, `date_classement`).

### `dates_classement`

`date_classement` TEXT, `sexe` TEXT, `nb_joueurs` INTEGER, PK (`date_classement`, `sexe`).
`nb_joueurs` = total officiel annoncé par l'API (anonymes et mineurs **compris**) ; le nombre de lignes publiées dans `classements` pour cette date est donc un peu plus faible.

### `clubs` et `ligues` — à la dernière date de chaque sexe

- `clubs(club, ligue, sexe, nb_joueurs)` — unique sur (`club`, `ligue`, `sexe`)
- `ligues(ligue, sexe, nb_joueurs)` — unique sur (`ligue`, `sexe`)

`nb_joueurs` = joueurs **publiés** (hors anonymes et mineurs).

### `meta`

`meta(cle, valeur)` : `version_contrat`, `genere_le`, `source`.

## Index

- `classements(date_classement, sexe, rang)` — classement d'une date
- `joueurs(nom_recherche)` — recherche par préfixe (`LIKE 'jean dup%'`)
- `joueurs(sexe, rang)`, `joueurs(club, sexe, rang)`, `joueurs(ligue, sexe, rang)`

## Exemples

```sql
-- Classement femmes de la dernière date, top 100
SELECT j.slug, j.prenom, j.nom, c.rang, c.points, c.club
FROM classements c JOIN joueurs j USING (id_crm)
WHERE c.date_classement = (SELECT max(date_classement) FROM dates_classement WHERE sexe = 'F')
  AND c.sexe = 'F'
ORDER BY c.rang LIMIT 100;

-- Historique d'un joueur
SELECT date_classement, rang, points FROM classements
WHERE id_crm = (SELECT id_crm FROM joueurs WHERE slug = ?) ORDER BY date_classement;
```

## Historique des changements

- **1.1** (déc. 2026) : ajout de la colonne `classements.sexe` (le même jour, H et F sont deux classements distincts : sans elle, l'index date+rang mélangerait les deux). Ajout de la table `meta`. Rétro-compatible avec 1.0.
- **1.0** : schéma initial demandé.
