"""Chemins et réglages communs du pipeline.

Toutes les données vivent dans `pipeline/data/` (ignoré par git : données personnelles).
On peut changer l'emplacement avec la variable d'environnement PADEL_DATA.
"""

import logging
import os
import sys
from pathlib import Path

DOSSIER_PIPELINE = Path(__file__).resolve().parents[2]
DOSSIER_SQL = DOSSIER_PIPELINE / "sql"
DOSSIER_DATA = Path(os.environ.get("PADEL_DATA", DOSSIER_PIPELINE / "data"))

FICHIER_DATES = DOSSIER_DATA / "dates_classement.json"
DOSSIER_BRUT = DOSSIER_DATA / "brut"
DOSSIER_LOGS = DOSSIER_DATA / "logs"
FICHIER_DUCKDB = DOSSIER_DATA / "padel.duckdb"
DOSSIER_EXPORT = DOSSIER_DATA / "export"
FICHIER_SQLITE = DOSSIER_EXPORT / "padel.sqlite"

SEXES = ("H", "F")
JOUEURS_PAR_PAGE = 100
PREMIER_MOIS = (2018, 10)  # plus ancien classement connu dans l'API : 2018-10-15


def dossier_brut(sexe: str, date: str) -> Path:
    return DOSSIER_BRUT / sexe / date


def fichier_page(sexe: str, date: str, page: int) -> Path:
    return dossier_brut(sexe, date) / f"p{page}.json.gz"


def nb_pages(total: int) -> int:
    return (total + JOUEURS_PAR_PAGE - 1) // JOUEURS_PAR_PAGE


def configurer_logs(nom: str) -> logging.Logger:
    """Logs à la fois à l'écran et dans data/logs/<nom>.log."""
    DOSSIER_LOGS.mkdir(parents=True, exist_ok=True)
    format_ = logging.Formatter("%(asctime)s %(levelname)s %(message)s", "%Y-%m-%d %H:%M:%S")
    logger = logging.getLogger("padel")
    if not logger.handlers:
        logger.setLevel(logging.INFO)
        ecran = logging.StreamHandler(sys.stdout)
        ecran.setFormatter(format_)
        logger.addHandler(ecran)
    fichier = logging.FileHandler(DOSSIER_LOGS / f"{nom}.log", encoding="utf-8")
    fichier.setFormatter(format_)
    logger.addHandler(fichier)
    return logger
