# État du pipeline (mis à jour le 2026-12-06 21:45)

## Export disponible pour le site

- Fichier : `/DATA/Projets/Padel/data-padel/pipeline/data/export/padel.sqlite` (schéma : `CONTRAT.md`, version 1.1)
- **Vraies données** dès maintenant : classement **femmes du 2026-12-01** (21 115 joueuses publiées sur 23 950 ;
  2 216 anonymes et 619 mineures exclues). Les autres classements arrivent au fil de l'aspiration ;
  l'export est régénéré à la fin (ou à la main : `uv run padel charger && uv run padel exporter`).
- Seuls les classements complets sont dans l'export ; voir la table `dates_classement` pour savoir lesquels.

## Dates découvertes

88 dates de classement (176 date×sexe) du **2018-10-15** au **2026-12-01**, 5,39 millions de lignes joueur au total.
- 2018-10 → 2021-12 : le 15 du mois ; 2022 → : 1er mardi/mercredi (sondé).
- **Aucun classement dans l'API** pour 2020-04 → 2020-07 et 2020-12 → 2021-06 (tous les jours du mois sondés ;
  gel Covid). Un PDF « mars 2021 » existe pourtant chez Padel Magazine : à récupérer éventuellement par PDF.

## Aspiration complète (en cours)

- Lancée le 2026-12-06 à 21:41 : `nohup setsid bash run_all.sh` (aspiration puis chargement + export automatiques à la fin).
- **PID** : `run_all.sh` = **247375**, processus Python `padel aspirer` = **247388**
- Volume : 53 702 pages restantes à 1 req/s ≈ **15 h** → fin estimée le 2026-12-07 vers 13 h.
- Logs : `data/logs/run_all.out` (vue d'ensemble), `data/logs/aspirer.log` (détail, progression toutes les 100 pages).
- Arrêter : `kill 247375 247388` ; reprendre : `nohup setsid bash run_all.sh > data/logs/run_all.out 2>&1 &`
  (les pages déjà présentes sont sautées).
- Ordre : 2026-12-01 H, puis les classements du plus petit (2018) au plus gros (2026).

## Points d'attention

- Le classement du mois en cours peut encore bouger côté FFT (total H 2026-12-01 passé de 166 252 à 166 254 pendant
  le téléchargement). Le pipeline suit le nouveau total ; quelques joueurs à la frontière des pages peuvent manquer
  ou être en double (dédoublonnés au chargement). Re-télécharger le mois courant plus tard si besoin :
  `rm -r data/brut/H/2026-12-01 && uv run padel aspirer --date 2026-12-01`.
- Anonymes : l'API renvoie `nom` et `prenom` à null (pas le texte « Joueur anonyme »).
