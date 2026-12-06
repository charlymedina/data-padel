"""Étape 1 : découvrir les dates de classement réellement présentes dans l'API.

L'API ne répond que pour la date EXACTE d'un classement. On sonde donc, mois par mois,
des jours candidats jusqu'à trouver celui qui renvoie des joueurs :
- 2018-10 → 2021-12 : le 15 d'abord, puis les autres jours (trous Covid) ;
- 2022 → aujourd'hui : les mardis/mercredis des 10 premiers jours, puis les autres jours.
Les 12 dernières dates sont lues directement dans les « référentiels » de l'API.

Le résultat (data/dates_classement.json) est réutilisé : on ne re-sonde que les mois inconnus
(et les mois récents restés sans classement), ce qui rend la mise à jour mensuelle très rapide.
"""

import calendar
import json
import logging
import os
from datetime import date, datetime

from .api import ClientTenup
from .config import FICHIER_DATES, PREMIER_MOIS, SEXES

log = logging.getLogger("padel")

MARDI, MERCREDI = 1, 2
MOIS_RECENTS_A_RESONDER = 3  # un mois « sans classement » récent peut encore en recevoir un


def lire_dates() -> dict:
    if FICHIER_DATES.exists():
        return json.loads(FICHIER_DATES.read_text(encoding="utf-8"))
    return {"dates": [], "mois_sans_classement": []}


def ecrire_dates(etat: dict) -> None:
    etat = {
        **etat,
        "mise_a_jour": datetime.now().isoformat(timespec="seconds"),
        "dates": sorted(etat["dates"], key=lambda d: (d["date"], d["sexe"])),
        "mois_sans_classement": sorted(set(etat["mois_sans_classement"])),
    }
    FICHIER_DATES.parent.mkdir(parents=True, exist_ok=True)
    temporaire = FICHIER_DATES.with_suffix(".tmp")
    temporaire.write_text(json.dumps(etat, ensure_ascii=False, indent=1), encoding="utf-8")
    os.replace(temporaire, FICHIER_DATES)


def liste_mois(jusqu_a: date) -> list[tuple[int, int]]:
    annee, mois = PREMIER_MOIS
    resultat = []
    while (annee, mois) <= (jusqu_a.year, jusqu_a.month):
        resultat.append((annee, mois))
        annee, mois = (annee + 1, 1) if mois == 12 else (annee, mois + 1)
    return resultat


def jours_candidats(annee: int, mois: int, aujourd_hui: date) -> list[date]:
    """Jours à essayer pour un mois, du plus probable au moins probable."""
    nb_jours = calendar.monthrange(annee, mois)[1]
    tous = [date(annee, mois, j) for j in range(1, nb_jours + 1)]
    if annee <= 2021:
        prioritaires = [date(annee, mois, 15)]
    else:
        prioritaires = [d for d in tous[:10] if d.weekday() in (MARDI, MERCREDI)]
    autres = [d for d in tous if d not in prioritaires]
    return [d for d in prioritaires + autres if d <= aujourd_hui]


def cle_mois(jour: str) -> str:
    return jour[:7]


def decouvrir_dates(tout_resonder: bool = False) -> dict:
    aujourd_hui = date.today()
    etat = {"dates": [], "mois_sans_classement": []} if tout_resonder else lire_dates()
    connues = {(d["date"], d["sexe"]) for d in etat["dates"]}
    mois_connus = {cle_mois(d["date"]) for d in etat["dates"]}
    tous_mois = liste_mois(aujourd_hui)
    limite_recents = {f"{a:04d}-{m:02d}" for a, m in tous_mois[-MOIS_RECENTS_A_RESONDER:]}
    sans = {m for m in etat["mois_sans_classement"] if m not in limite_recents}

    with ClientTenup() as client:
        def ajouter(jour: str, sexe: str, total: int) -> None:
            if (jour, sexe) not in connues and total > 0:
                etat["dates"].append({"date": jour, "sexe": sexe, "nb_joueurs": total})
                connues.add((jour, sexe))
                mois_connus.add(cle_mois(jour))
                log.info("date trouvée : %s %s (%d joueurs)", jour, sexe, total)

        def sonder_les_deux_sexes(jour: str, total_h: int) -> None:
            ajouter(jour, "H", total_h)
            if (jour, "F") not in connues:
                total_f = client.recherche("F", jour)["total"] or 0
                ajouter(jour, "F", total_f)
                if total_f == 0:
                    log.warning("%s : classement H trouvé mais pas F", jour)

        # 1) Les 12 dernières dates, données par l'API elle-même
        referentiels = client.recherche("H", None, referentiels=True).get("referentiels") or {}
        for jour in referentiels.get("datesClassement", []):
            if (jour, "H") not in connues:
                sonder_les_deux_sexes(jour, client.recherche("H", jour)["total"] or 0)
        ecrire_dates(etat)

        # 2) Sondage mois par mois pour le reste
        for annee, mois in tous_mois:
            cle = f"{annee:04d}-{mois:02d}"
            if cle in mois_connus or cle in sans:
                continue
            trouve = False
            for jour in jours_candidats(annee, mois, aujourd_hui):
                total = client.recherche("H", jour.isoformat())["total"] or 0
                if total > 0:
                    sonder_les_deux_sexes(jour.isoformat(), total)
                    trouve = True
                    break
            if trouve:
                etat["mois_sans_classement"] = [m for m in etat["mois_sans_classement"] if m != cle]
            else:
                log.info("aucun classement en %s", cle)
                etat["mois_sans_classement"].append(cle)
            ecrire_dates(etat)

        log.info("découverte terminée : %d dates×sexe, %d requêtes", len(etat["dates"]),
                 client.nb_requetes)
    ecrire_dates(etat)
    return lire_dates()


def mettre_a_jour_total(sexe: str, jour: str, total: int) -> None:
    """Le classement a changé de taille côté FFT : on mémorise le nouveau total."""
    etat = lire_dates()
    etat["dates"] = [{**d, "nb_joueurs": total} if (d["date"], d["sexe"]) == (jour, sexe) else d
                     for d in etat["dates"]]
    ecrire_dates(etat)


def dates_a_aspirer() -> list[dict]:
    """Liste [{date, sexe, nb_joueurs}] lue dans data/dates_classement.json."""
    return [d for d in lire_dates()["dates"] if d["sexe"] in SEXES and d["nb_joueurs"] > 0]
