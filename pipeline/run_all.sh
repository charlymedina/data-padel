#!/usr/bin/env bash
# Lance tout le pipeline : découverte des dates → aspiration → chargement DuckDB → export SQLite.
# Reprenable : relancer le script reprend là où il s'était arrêté.
# Usage : ./run_all.sh            (au premier plan)
#         nohup ./run_all.sh > data/logs/run_all.out 2>&1 &   (en arrière-plan)
set -euo pipefail

cd "$(dirname "$0")"
export PATH=/root/.claude/tools/bin:$PATH
mkdir -p data/logs

echo "== $(date '+%F %T') découverte des dates"
uv run padel decouvrir_dates

echo "== $(date '+%F %T') aspiration (≈ 1 req/s)"
code=0
uv run padel aspirer || code=$?
if [ "$code" -eq 2 ]; then
  echo "!! L'API Ten'Up refuse les requêtes (403/429) : arrêt. Relancer plus tard."
elif [ "$code" -ne 0 ]; then
  echo "!! Aspiration incomplète (code $code) : on charge quand même ce qui est complet."
fi

echo "== $(date '+%F %T') chargement DuckDB"
uv run padel charger

echo "== $(date '+%F %T') export SQLite"
uv run padel exporter

echo "== $(date '+%F %T') terminé (code aspiration : $code)"
exit "$code"
