# Pipeline data-padel

Récupère les classements padel FFT publics (API Ten'Up, sans compte) depuis octobre 2018,
les range dans une base DuckDB, puis produit la base SQLite du site.

```
API Ten'Up ──decouvrir_dates──▶ data/dates_classement.json
           ──aspirer─────────▶ data/brut/{H|F}/{date}/p{N}.json.gz   (JSON brut, compressé)
                     charger ─▶ data/padel.duckdb                     (SQL : sql/charger.sql)
                    exporter ─▶ data/export/padel.sqlite              (SQL : sql/exporter.sql, contrat : CONTRAT.md)
```

`data/` n'est **jamais** commité (données personnelles, cf. `.gitignore`).

## Prérequis

`uv` (déjà installé dans `/root/.claude/tools/bin`). Rien d'autre : uv installe Python et les dépendances
dans `pipeline/.venv`.

```bash
export PATH=/root/.claude/tools/bin:$PATH
cd /DATA/Projets/Padel/data-padel/pipeline
```

## Tout lancer

```bash
nohup bash run_all.sh > data/logs/run_all.out 2>&1 &   # en arrière-plan
tail -f data/logs/aspirer.log                          # suivre la progression
```

## Étapes une par une

```bash
uv run padel decouvrir_dates          # sonde les dates (ne re-sonde que les mois inconnus)
uv run padel aspirer                  # télécharge ce qui manque (1 req/s, reprenable)
uv run padel aspirer --sexe F --date 2026-12-01   # un seul classement
uv run padel charger                  # recharge DuckDB (idempotent)
uv run padel exporter                 # régénère padel.sqlite
```

## Reprendre après un arrêt

Relancer simplement la même commande : les pages déjà téléchargées sont sautées.
- Code de sortie **2** : l'API a répondu 403/429 plusieurs fois de suite → attendre (quelques heures) avant de relancer.
- Code **1** : quelques pages ont échoué (réseau) → relancer.
- `charger`/`exporter` ne prennent que les classements **complets** : on peut exporter à tout moment.

Arrêter une aspiration en cours : `kill <PID>` (PID noté dans `ETAT.md`, ou `ps aux | grep "padel aspirer"`).

## Mise à jour mensuelle

Chaque mois, après la publication FFT (1er mardi/mercredi du mois) :

```bash
bash run_all.sh
```

La découverte ne sonde que les nouveaux mois (quelques requêtes), l'aspiration ne télécharge que le nouveau
classement (≈ 1 900 pages, ≈ 35 min), puis chargement et export (quelques minutes).

## Explorer les données en SQL

```bash
uv run python -c "import duckdb; duckdb.connect('data/padel.duckdb', read_only=True).sql('SELECT * FROM joueurs LIMIT 10').show()"
```

Tables DuckDB : `lignes_brutes` (tout le brut), `classements`, `joueurs`, `dates_classement`, et `export_*`.

## Prudence

- 1 requête/seconde maximum, User-Agent de navigateur générique, arrêt automatique si l'API nous refuse.
- Les « Joueur anonyme » et les mineurs ne sont jamais exportés (voir `CONTRAT.md`).
