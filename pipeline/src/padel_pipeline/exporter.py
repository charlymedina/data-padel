"""Étape 4 : produire data/export/padel.sqlite pour le site (contrat : CONTRAT.md).

Les tables sont préparées dans DuckDB par sql/exporter.sql, puis recopiées dans un fichier
SQLite neuf. Le fichier est écrit à côté puis renommé : le site ne voit jamais un fichier
à moitié écrit.
"""

import logging
import os
import sqlite3

import duckdb

from .config import DOSSIER_SQL, FICHIER_DUCKDB, FICHIER_SQLITE

log = logging.getLogger("padel")

LOT = 50_000

SCHEMA_SQLITE = """
CREATE TABLE joueurs (
    id_crm INTEGER PRIMARY KEY,
    slug TEXT NOT NULL UNIQUE,
    nom TEXT, prenom TEXT,
    sexe TEXT NOT NULL CHECK (sexe IN ('H', 'F')),
    nationalite TEXT, club TEXT, ligue TEXT, comite TEXT,
    age_sportif INTEGER, rang INTEGER, points REAL, nb_tournois INTEGER, meilleur_rang INTEGER,
    assimile INTEGER NOT NULL CHECK (assimile IN (0, 1)),
    date_premier_classement TEXT NOT NULL, date_dernier_classement TEXT NOT NULL,
    licence TEXT,
    nom_recherche TEXT NOT NULL
);
CREATE TABLE classements (
    id_crm INTEGER NOT NULL REFERENCES joueurs(id_crm),
    date_classement TEXT NOT NULL,
    sexe TEXT NOT NULL,
    rang INTEGER, points REAL, nb_tournois INTEGER, evolution INTEGER,
    club TEXT, ligue TEXT,
    PRIMARY KEY (id_crm, date_classement)
) WITHOUT ROWID;
CREATE TABLE dates_classement (
    date_classement TEXT NOT NULL, sexe TEXT NOT NULL, nb_joueurs INTEGER,
    PRIMARY KEY (date_classement, sexe)
);
CREATE TABLE clubs (club TEXT NOT NULL, ligue TEXT, sexe TEXT NOT NULL, nb_joueurs INTEGER NOT NULL);
CREATE TABLE ligues (ligue TEXT NOT NULL, sexe TEXT NOT NULL, nb_joueurs INTEGER NOT NULL);
CREATE TABLE meta (cle TEXT PRIMARY KEY, valeur TEXT);
"""

INDEX_SQLITE = """
CREATE INDEX idx_classements_date_rang ON classements(date_classement, sexe, rang);
CREATE INDEX idx_joueurs_nom_recherche ON joueurs(nom_recherche);
CREATE INDEX idx_joueurs_sexe_rang ON joueurs(sexe, rang);
CREATE INDEX idx_joueurs_club ON joueurs(club, sexe, rang);
CREATE INDEX idx_joueurs_ligue ON joueurs(ligue, sexe, rang);
CREATE UNIQUE INDEX idx_clubs ON clubs(club, ligue, sexe);
CREATE UNIQUE INDEX idx_ligues ON ligues(ligue, sexe);
"""

TABLES = ("joueurs", "classements", "dates_classement", "clubs", "ligues")

# Garde-fou : aucune colonne de contact ne doit jamais partir dans l'export
COLONNES_INTERDITES = ("mail", "email", "telephone", "tel", "phone", "portable")


def _copier(source: duckdb.DuckDBPyConnection, cible: sqlite3.Connection, table: str) -> int:
    resultat = source.execute(f"SELECT * FROM export_{table}")
    colonnes = [d[0] for d in resultat.description]
    interdites = [c for c in colonnes if any(m in c.lower().split("_") for m in COLONNES_INTERDITES)]
    if interdites:
        raise RuntimeError(f"colonnes de contact interdites dans {table} : {interdites}")
    requete = f"INSERT INTO {table} ({', '.join(colonnes)}) VALUES ({', '.join('?' * len(colonnes))})"
    total = 0
    while lot := resultat.fetchmany(LOT):
        cible.executemany(requete, lot)
        total += len(lot)
    return total


def _verifier(cible: sqlite3.Connection) -> None:
    """Contrôles avant publication : règles anonymes/mineurs et cohérence."""
    controles = {
        "joueur anonyme publié": "SELECT count(*) FROM joueurs WHERE coalesce(nom, '') = '' AND coalesce(prenom, '') = '' "
                                 "OR lower(coalesce(nom, '') || ' ' || coalesce(prenom, '')) LIKE '%anonyme%'",
        "mineur publié": "SELECT count(*) FROM joueurs WHERE age_sportif IS NULL OR age_sportif < 18",
        "classement sans joueur": "SELECT count(*) FROM classements c LEFT JOIN joueurs j USING (id_crm) WHERE j.id_crm IS NULL",
        "slug invalide": "SELECT count(*) FROM joueurs WHERE slug GLOB '*[^a-z0-9-]*'",
    }
    for libelle, requete in controles.items():
        n = cible.execute(requete).fetchone()[0]
        if n:
            raise RuntimeError(f"contrôle échoué : {libelle} ({n} lignes)")


def exporter() -> int:
    FICHIER_SQLITE.parent.mkdir(parents=True, exist_ok=True)
    temporaire = FICHIER_SQLITE.with_suffix(".sqlite.tmp")
    temporaire.unlink(missing_ok=True)
    with duckdb.connect(str(FICHIER_DUCKDB)) as source:
        source.execute((DOSSIER_SQL / "exporter.sql").read_text(encoding="utf-8"))
        cible = sqlite3.connect(temporaire)
        try:
            cible.executescript("PRAGMA journal_mode = OFF; PRAGMA synchronous = OFF;" + SCHEMA_SQLITE)
            for table in TABLES:
                n = _copier(source, cible, table)
                log.info("export %s : %d lignes", table, n)
            cible.executemany("INSERT INTO meta VALUES (?, ?)", [
                ("version_contrat", "1.1"),
                ("genere_le", source.execute("SELECT strftime(now(), '%Y-%m-%dT%H:%M:%S')").fetchone()[0]),
                ("source", "API publique Ten'Up (FFT), classements padel"),
            ])
            cible.executescript(INDEX_SQLITE)
            cible.commit()
            _verifier(cible)
            cible.execute("ANALYZE")
            cible.commit()
        finally:
            cible.close()
    os.replace(temporaire, FICHIER_SQLITE)
    log.info("export écrit : %s (%.1f Mo)", FICHIER_SQLITE, FICHIER_SQLITE.stat().st_size / 1e6)
    return 0
