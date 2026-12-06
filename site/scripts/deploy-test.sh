#!/usr/bin/env bash
# Met en ligne la VERSION DE TEST (non référencée) du site sur Cloudflare Workers + D1.
#
#   1. rafraîchit l'export SQLite du pipeline (padel charger + padel exporter) ;
#   2. crée la base D1 « data-padel-test » si elle n'existe pas, et note son identifiant dans wrangler.jsonc ;
#   3. construit le site en cible cloudflare (noindex partout, bandeau « Version de test ») ;
#   4. importe les données dans D1 (tables supprimées puis recréées : relançable sans risque) ;
#   5. déploie le Worker « data-padel-test » (URL en *.workers.dev).
#
# Usage (depuis n'importe où) :
#   bash site/scripts/deploy-test.sh                 # tout
#   bash site/scripts/deploy-test.sh --sans-export   # garde l'export SQLite existant
#   bash site/scripts/deploy-test.sh --local         # pas de Cloudflare : base D1 locale + aperçu sur :4321
#   D1_DEPUIS=2024-01-01 bash site/scripts/deploy-test.sh   # n'importe que les classements depuis cette date
#
# Identifiants Cloudflare : fichier /root/.claude/dotfiles/cloudflare-padel.env (hors dépôt), contenant
#   CLOUDFLARE_API_TOKEN=...   (droits : Workers Scripts Edit, D1 Edit, Account Settings Read)
#   CLOUDFLARE_ACCOUNT_ID=...
# (ou variable FICHIER_IDENTIFIANTS=chemin). Son contenu n'est jamais affiché.
#
# Pendant l'aspiration du pipeline : `padel charger` lit le brut sans gêner l'aspiration (qui n'ouvre pas
# DuckDB). Si DuckDB est verrouillé (chargement déjà en cours, par ex. fin de run_all.sh), le script
# le signale et continue avec l'export existant.
set -euo pipefail

SITE="$(cd "$(dirname "$0")/.." && pwd)"
PIPELINE="$SITE/../pipeline"
BASE_D1="data-padel-test"
DOSSIER_SQL="$SITE/scripts/.d1-import"
FICHIER_IDENTIFIANTS="${FICHIER_IDENTIFIANTS:-/root/.claude/dotfiles/cloudflare-padel.env}"
export PATH="/root/.claude/tools/bin:$PATH"
export WRANGLER_SEND_METRICS=false

AVEC_EXPORT=1
LOCAL=0
for arg in "$@"; do
  case "$arg" in
    --sans-export) AVEC_EXPORT=0 ;;
    --local) LOCAL=1 ;;
    *) echo "Option inconnue : $arg" >&2; exit 64 ;;
  esac
done

etape() { echo; echo "== $(date '+%T') $*"; }
wrangler() { (cd "$SITE" && npx --no-install wrangler "$@"); }

# --- 0. Identifiants Cloudflare (sauf mode local) ----------------------------------------------
if [ "$LOCAL" -eq 0 ]; then
  if [ ! -f "$FICHIER_IDENTIFIANTS" ]; then
    echo "Fichier d'identifiants absent : $FICHIER_IDENTIFIANTS" >&2
    echo "Le créer avec CLOUDFLARE_API_TOKEN=... et CLOUDFLARE_ACCOUNT_ID=... (ou lancer avec --local)." >&2
    exit 1
  fi
  set -a
  # shellcheck disable=SC1090
  source "$FICHIER_IDENTIFIANTS"
  set +a
  : "${CLOUDFLARE_API_TOKEN:?CLOUDFLARE_API_TOKEN manquant dans $FICHIER_IDENTIFIANTS}"
  : "${CLOUDFLARE_ACCOUNT_ID:?CLOUDFLARE_ACCOUNT_ID manquant dans $FICHIER_IDENTIFIANTS}"
fi

# --- 1. Export SQLite ---------------------------------------------------------------------------
EXPORT="$PIPELINE/data/export/padel.sqlite"
if [ "$AVEC_EXPORT" -eq 1 ]; then
  etape "rafraîchissement de l'export (padel charger + padel exporter)"
  if ! (cd "$PIPELINE" && uv run padel charger && uv run padel exporter); then
    echo "!! Export non rafraîchi (DuckDB verrouillé par un chargement en cours ?) : on garde l'export existant." >&2
  fi
fi
[ -f "$EXPORT" ] || { echo "Export introuvable : $EXPORT" >&2; exit 1; }
echo "Export utilisé : $EXPORT ($(du -h "$EXPORT" | cut -f1))"

# --- 2. Base D1 ---------------------------------------------------------------------------------
if [ "$LOCAL" -eq 0 ]; then
  etape "base D1 « $BASE_D1 »"
  id_base() {
    wrangler d1 list --json | node -e '
      let s = ""; process.stdin.on("data", (d) => (s += d)).on("end", () => {
        const liste = JSON.parse(s.slice(s.indexOf("[")));
        const b = liste.find((x) => x.name === process.argv[1]);
        process.stdout.write(b ? b.uuid : "");
      });' "$BASE_D1"
  }
  ID="$(id_base)"
  if [ -z "$ID" ]; then
    echo "Création de la base…"
    wrangler d1 create "$BASE_D1" --location weur --update-config=false >/dev/null
    ID="$(id_base)"
  fi
  [ -n "$ID" ] || { echo "Impossible de trouver l'identifiant de la base $BASE_D1" >&2; exit 1; }
  echo "Identifiant : $ID"
  # L'identifiant (non secret) doit être dans wrangler.jsonc AVANT le build, qui le recopie dans dist/.
  node -e '
    const fs = require("fs"); const f = process.argv[1];
    fs.writeFileSync(f, fs.readFileSync(f, "utf8").replace(/("database_id":\s*")[^"]*(")/, `$1${process.argv[2]}$2`));
  ' "$SITE/wrangler.jsonc" "$ID"
fi

# --- 3. Build -----------------------------------------------------------------------------------
etape "build du site (cible cloudflare, version de test)"
(cd "$SITE" && rm -rf dist && CIBLE=cloudflare SITE_TEST=1 npx --no-install astro build)
grep -q "X-Robots-Tag: noindex, nofollow" "$SITE/dist/client/_headers" || { echo "_headers sans noindex : arrêt" >&2; exit 1; }

# --- 4. Import des données ----------------------------------------------------------------------
etape "génération des fichiers SQL"
(cd "$SITE" && node scripts/d1-sql.mjs --base "$EXPORT" --sortie "$DOSSIER_SQL")

CIBLE_D1="--remote"
[ "$LOCAL" -eq 1 ] && CIBLE_D1="--local"
etape "import dans D1 ($CIBLE_D1)"
for f in $(cd "$DOSSIER_SQL" && ls ./*.sql | sort); do
  echo "  $f"
  wrangler d1 execute "$BASE_D1" "$CIBLE_D1" --file "$DOSSIER_SQL/$f" --yes >/dev/null
done
wrangler d1 execute "$BASE_D1" "$CIBLE_D1" --json \
  --command "SELECT (SELECT COUNT(*) FROM joueurs) AS joueurs, (SELECT COUNT(*) FROM classements) AS classements" \
  | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{const r=JSON.parse(s.slice(s.indexOf("[")))[0].results[0];console.log(`  contrôle : ${r.joueurs} joueurs, ${r.classements} lignes de classement`);})'
rm -rf "$DOSSIER_SQL" # données joueurs : on ne les laisse pas traîner

# --- 5. Mise en ligne ---------------------------------------------------------------------------
if [ "$LOCAL" -eq 1 ]; then
  etape "aperçu local : http://localhost:4321 (arrêt : cd site && CIBLE=cloudflare npx astro preview stop)"
  cd "$SITE" && CIBLE=cloudflare exec npx --no-install astro preview --host 0.0.0.0 --port 4321
fi
etape "déploiement du Worker"
SORTIE="$(wrangler deploy 2>&1)" || { echo "$SORTIE" >&2; exit 1; }
echo "$SORTIE" | grep -v -i "token" || true
URL="$(echo "$SORTIE" | grep -o 'https://[a-z0-9.-]*workers\.dev' | head -1 || true)"
echo
echo "Site de test en ligne : ${URL:-voir la sortie ci-dessus}"
