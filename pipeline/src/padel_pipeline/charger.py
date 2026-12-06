"""Étape 3 : charger le brut dans DuckDB (data/padel.duckdb).

Seuls les classements COMPLETS (toutes les pages téléchargées) sont chargés, pour ne jamais
publier un classement à moitié. Les transformations sont en SQL lisible : sql/charger.sql.
Idempotent : tout est reconstruit à chaque lancement.
"""

import logging

import duckdb

from .aspirer import classement_complet
from .config import DOSSIER_SQL, FICHIER_DUCKDB, dossier_brut
from .decouvrir import dates_a_aspirer

log = logging.getLogger("padel")

STRUCTURE_JOUEUR = """STRUCT(
    position BIGINT, idCrm BIGINT, club VARCHAR, classement BIGINT, classementFip BIGINT,
    evolution BIGINT, nom VARCHAR, prenom VARCHAR, meilleurClassement BIGINT,
    nationalite VARCHAR, ageSportif INTEGER, points DOUBLE, nombreTournoisJoues INTEGER,
    ligue VARCHAR, comite VARCHAR, categorieAge INTEGER, assimilation BOOLEAN
)[]"""


def _creer_entrees(con: duckdb.DuckDBPyConnection) -> int:
    classements = dates_a_aspirer()
    con.execute("""CREATE OR REPLACE TABLE dates_classement (
        date_classement DATE, sexe VARCHAR, nb_joueurs INTEGER, complet BOOLEAN,
        PRIMARY KEY (date_classement, sexe))""")
    complets = []
    for c in classements:
        complet = classement_complet(c["sexe"], c["date"], c["nb_joueurs"])
        con.execute("INSERT INTO dates_classement VALUES (?, ?, ?, ?)",
                    [c["date"], c["sexe"], c["nb_joueurs"], complet])
        if complet:
            complets.append(str(dossier_brut(c["sexe"], c["date"]) / "*.json.gz"))
    log.info("%d classements complets sur %d découverts", len(complets), len(classements))
    if not complets:
        con.execute(f"""CREATE OR REPLACE TEMP TABLE pages_brutes
            (filename VARCHAR, total BIGINT, joueurs {STRUCTURE_JOUEUR})""")
        return 0
    # Une vue ne peut pas recevoir de paramètre : on écrit la liste des fichiers en littéral SQL
    fichiers = "[" + ", ".join("'" + f.replace("'", "''") + "'" for f in complets) + "]"
    con.execute(f"""CREATE OR REPLACE TEMP VIEW pages_brutes AS
        SELECT filename, total, joueurs
        FROM read_json({fichiers}, filename = true, format = 'auto',
                       columns = {{total: 'BIGINT', joueurs: '{STRUCTURE_JOUEUR}'}})""")
    return len(complets)


def charger() -> int:
    FICHIER_DUCKDB.parent.mkdir(parents=True, exist_ok=True)
    with duckdb.connect(str(FICHIER_DUCKDB)) as con:
        _creer_entrees(con)
        con.execute((DOSSIER_SQL / "charger.sql").read_text(encoding="utf-8"))
        for table in ("lignes_brutes", "classements", "joueurs", "dates_classement"):
            n = con.execute(f"SELECT count(*) FROM {table}").fetchone()[0]
            log.info("table %s : %d lignes", table, n)
        anonymes, mineurs = con.execute(
            "SELECT count(*) FILTER (anonyme), count(*) FILTER (mineur AND NOT anonyme) FROM joueurs"
        ).fetchone()
        log.info("joueurs exclus de la publication : %d anonymes, %d mineurs", anonymes, mineurs)
    return 0
