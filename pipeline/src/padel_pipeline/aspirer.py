"""Étape 2 : télécharger toutes les pages de chaque classement (date × sexe).

Chaque page est stockée telle quelle (JSON brut compressé) dans
data/brut/{sexe}/{date}/p{N}.json.gz. Le script est REPRENABLE : une page déjà présente
n'est jamais retéléchargée, on peut donc l'arrêter et le relancer à volonté.

Ordre : d'abord la date la plus récente (F puis H), ensuite les autres classements du plus
petit au plus gros (donc les anciens d'abord), pour avoir vite des données utilisables.
"""

import gzip
import json
import logging
import os
import time

from .api import Bloque, ClientTenup, ErreurApi
from .config import JOUEURS_PAR_PAGE, dossier_brut, fichier_page, nb_pages
from .decouvrir import dates_a_aspirer, mettre_a_jour_total

log = logging.getLogger("padel")

MAX_ECHECS_CONSECUTIFS = 3


def ordre_de_telechargement(classements: list[dict]) -> list[dict]:
    if not classements:
        return []
    plus_recente = max(c["date"] for c in classements)
    recents = sorted((c for c in classements if c["date"] == plus_recente),
                     key=lambda c: c["nb_joueurs"])
    autres = sorted((c for c in classements if c["date"] != plus_recente),
                    key=lambda c: (c["nb_joueurs"], c["date"]))
    return recents + autres


def pages_manquantes(sexe: str, date: str, total: int) -> list[int]:
    return [p for p in range(1, nb_pages(total) + 1) if not fichier_page(sexe, date, p).exists()]


def classement_complet(sexe: str, date: str, total: int) -> bool:
    return not pages_manquantes(sexe, date, total)


def enregistrer_page(sexe: str, date: str, page: int, donnees: dict) -> None:
    chemin = fichier_page(sexe, date, page)
    chemin.parent.mkdir(parents=True, exist_ok=True)
    temporaire = chemin.with_name(chemin.name + ".tmp")
    with gzip.open(temporaire, "wt", encoding="utf-8") as f:
        json.dump(donnees, f, ensure_ascii=False, separators=(",", ":"))
    os.replace(temporaire, chemin)


def verifier_page(donnees: dict, total: int, page: int) -> None:
    nb = len(donnees.get("joueurs") or [])
    dernier = nb_pages(total)
    attendu = JOUEURS_PAR_PAGE if page < dernier else total - (dernier - 1) * JOUEURS_PAR_PAGE
    if nb != attendu:
        log.warning("page %d : %d joueurs au lieu de %d", page, nb, attendu)


def aspirer_classement(client: ClientTenup, sexe: str, date: str, total: int,
                       compteur: dict) -> int:
    """Télécharge les pages manquantes d'un classement. Renvoie le total final.

    Le classement du mois en cours peut encore bouger (quelques joueurs ajoutés) : si l'API
    annonce un autre total, on le mémorise (dates_classement.json) et on complète les pages.
    """
    while manquantes := pages_manquantes(sexe, date, total):
        for page in manquantes:
            try:
                donnees = client.recherche(sexe, date, page)
            except ErreurApi as exc:
                compteur["echecs"] += 1
                compteur["reste"] = True
                log.error("page %s %s p%d abandonnée : %s", date, sexe, page, exc)
                if compteur["echecs"] >= MAX_ECHECS_CONSECUTIFS:
                    raise
                continue
            compteur["echecs"] = 0
            nouveau_total = donnees.get("total") or 0
            if nouveau_total and nouveau_total != total:
                log.warning("%s %s : le total passe de %d à %d (classement modifié côté FFT)",
                            date, sexe, total, nouveau_total)
                total = nouveau_total
                mettre_a_jour_total(sexe, date, total)
            verifier_page(donnees, total, page)
            enregistrer_page(sexe, date, page, donnees)
            compteur["faites"] += 1
            if compteur["faites"] % 100 == 0:
                ecoule = time.monotonic() - compteur["debut"]
                restant = (compteur["a_faire"] - compteur["faites"]) * ecoule / compteur["faites"]
                log.info("progression : %d/%d pages (%.1f %%), reste ≈ %.1f h",
                         compteur["faites"], compteur["a_faire"],
                         100 * compteur["faites"] / compteur["a_faire"], restant / 3600)
        if compteur["reste"]:
            break
    return total


def aspirer(sexe: str | None = None, date: str | None = None, max_classements: int | None = None) -> int:
    """Renvoie 0 si tout est fini, 1 s'il reste des pages (échecs), 2 si l'API nous bloque."""
    classements = [c for c in dates_a_aspirer()
                   if (sexe is None or c["sexe"] == sexe) and (date is None or c["date"] == date)]
    a_faire = [c for c in ordre_de_telechargement(classements)
               if not classement_complet(c["sexe"], c["date"], c["nb_joueurs"])]
    if max_classements:
        a_faire = a_faire[:max_classements]
    total_pages = sum(len(pages_manquantes(c["sexe"], c["date"], c["nb_joueurs"])) for c in a_faire)
    log.info("%d classements à compléter, %d pages à télécharger (≈ %.1f h à 1 req/s)",
             len(a_faire), total_pages, total_pages / 3600)

    reste_des_pages = False
    compteur = {"faites": 0, "echecs": 0, "reste": False, "a_faire": max(total_pages, 1),
                "debut": time.monotonic()}
    with ClientTenup() as client:
        for c in a_faire:
            s, d, total = c["sexe"], c["date"], c["nb_joueurs"]
            log.info("== %s %s : %d joueurs, %d pages manquantes", d, s, total,
                     len(pages_manquantes(s, d, total)))
            dossier_brut(s, d).mkdir(parents=True, exist_ok=True)
            compteur["reste"] = False
            try:
                aspirer_classement(client, s, d, total, compteur)
            except Bloque as exc:
                log.error("ARRÊT : %s", exc)
                return 2
            except ErreurApi:
                log.error("ARRÊT : %d échecs consécutifs", compteur["echecs"])
                return 1
            if compteur["reste"]:
                reste_des_pages = True
                log.warning("classement %s %s incomplet (pages en échec), à relancer", d, s)
            else:
                log.info("classement %s %s terminé", d, s)
    log.info("aspiration terminée : %d pages téléchargées", compteur["faites"])
    return 1 if reste_des_pages else 0
