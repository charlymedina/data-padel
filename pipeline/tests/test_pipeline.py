"""Tests du pipeline sur de fausses données (aucun appel réseau).

Lancer : uv run pytest
"""

import gzip
import importlib
import json
import sqlite3
from datetime import date

import pytest


@pytest.fixture()
def pipeline(tmp_path, monkeypatch):
    """Recharge les modules avec un dossier data/ temporaire."""
    monkeypatch.setenv("PADEL_DATA", str(tmp_path))
    import padel_pipeline.config as config
    importlib.reload(config)
    modules = {}
    for nom in ("decouvrir", "aspirer", "charger", "exporter"):
        modules[nom] = importlib.reload(importlib.import_module(f"padel_pipeline.{nom}"))
    modules["config"] = config
    return modules


def joueur(id_crm, nom, prenom, rang, age, position=None, **autres):
    return {"position": position or rang, "idCrm": id_crm, "club": "CLUB A", "classement": rang,
            "classementFip": None, "evolution": None, "nom": nom, "prenom": prenom,
            "meilleurClassement": rang, "nationalite": "FRA", "ageSportif": age, "points": 100 - rang,
            "nombreTournoisJoues": 3, "ligue": "CENTRE VAL DE LOIRE", "comite": "INDRE ET LOIRE",
            "categorieAge": 200, "assimilation": False, **autres}


def ecrire_classement(config, sexe, jour, joueurs):
    dossier = config.dossier_brut(sexe, jour)
    dossier.mkdir(parents=True, exist_ok=True)
    with gzip.open(dossier / "p1.json.gz", "wt", encoding="utf-8") as f:
        json.dump({"total": len(joueurs), "page": 1, "joueurs": joueurs}, f)
    return {"date": jour, "sexe": sexe, "nb_joueurs": len(joueurs)}


def test_jours_candidats_2019_commence_par_le_15(pipeline):
    jours = pipeline["decouvrir"].jours_candidats(2019, 3, date(2026, 12, 6))
    assert jours[0] == date(2019, 3, 15)
    assert len(jours) == 31


def test_jours_candidats_recents_mardi_mercredi_dabord(pipeline):
    jours = pipeline["decouvrir"].jours_candidats(2025, 12, date(2026, 12, 6))
    assert jours[:2] == [date(2025, 12, 2), date(2025, 12, 3)]
    assert all(j.weekday() in (1, 2) for j in jours[:3])


def test_jours_candidats_ne_depassent_pas_aujourdhui(pipeline):
    assert max(pipeline["decouvrir"].jours_candidats(2026, 12, date(2026, 12, 6))) == date(2026, 12, 6)


def test_ordre_recente_dabord_puis_plus_petits(pipeline):
    c = [{"date": "2026-12-01", "sexe": "H", "nb_joueurs": 900},
         {"date": "2026-12-01", "sexe": "F", "nb_joueurs": 100},
         {"date": "2025-01-07", "sexe": "H", "nb_joueurs": 500},
         {"date": "2018-10-15", "sexe": "F", "nb_joueurs": 50}]
    ordre = [(x["date"], x["sexe"]) for x in pipeline["aspirer"].ordre_de_telechargement(c)]
    assert ordre == [("2026-12-01", "F"), ("2026-12-01", "H"), ("2018-10-15", "F"), ("2025-01-07", "H")]


def test_nb_pages(pipeline):
    assert pipeline["config"].nb_pages(23950) == 240
    assert pipeline["config"].nb_pages(100) == 1


def test_export_exclut_anonymes_et_mineurs(pipeline):
    config = pipeline["config"]
    dates = [
        ecrire_classement(config, "F", "2026-11-03", [
            joueur(1, "DUPONT", "Élodie ", 1, 30),
            joueur(2, "Joueur anonyme", "", 2, 40),
            joueur(3, "MARTIN", "Léa", 3, 17),
            joueur(4, "PETIT", "Zoé", 4, 25),
        ]),
        ecrire_classement(config, "F", "2026-12-01", [
            joueur(1, "DUPONT", "Élodie ", 2, 30),
            joueur(3, "MARTIN", "Léa", 1, 18),       # majeure à la dernière apparition → publiée
            joueur(4, "Joueur anonyme", "", 3, 25),  # anonyme une fois → exclue partout
            joueur(5, "O'NEIL-ÇA", "Anne Marie", 4, 16),
            joueur(6, None, None, 5, 35),            # anonyme tel que renvoyé par l'API
        ]),
    ]
    config.FICHIER_DATES.write_text(json.dumps({"dates": dates, "mois_sans_classement": []}))

    assert pipeline["charger"].charger() == 0
    assert pipeline["exporter"].exporter() == 0

    con = sqlite3.connect(config.FICHIER_SQLITE)
    joueurs = {r[0]: r for r in con.execute(
        "SELECT id_crm, slug, nom_recherche, rang, date_premier_classement, date_dernier_classement, licence FROM joueurs")}
    assert set(joueurs) == {1, 3}
    assert joueurs[1][1:] == ("elodie-dupont-1", "elodie dupont", 2, "2026-11-03", "2026-12-01", None)
    assert {r[0] for r in con.execute("SELECT DISTINCT id_crm FROM classements")} == {1, 3}
    assert con.execute("SELECT count(*) FROM classements").fetchone()[0] == 4
    assert con.execute("SELECT * FROM dates_classement ORDER BY 1").fetchall() == [
        ("2026-11-03", "F", 4), ("2026-12-01", "F", 5)]
    assert con.execute("SELECT * FROM clubs").fetchall() == [("CLUB A", "CENTRE VAL DE LOIRE", "F", 2)]
    assert con.execute("SELECT * FROM ligues").fetchall() == [("CENTRE VAL DE LOIRE", "F", 2)]


class FauxClient:
    """Simule un classement qui grossit de 150 à 250 joueurs pendant le téléchargement."""

    def __init__(self):
        self.appels = []

    def recherche(self, sexe, date, page=1, referentiels=False):
        self.appels.append(page)
        total = 150 if len(self.appels) == 1 else 250
        debut = (page - 1) * 100
        nb = max(0, min(100, total - debut))
        return {"total": total, "page": page,
                "joueurs": [joueur(debut + i + 1, "X", "Y", debut + i + 1, 30) for i in range(nb)]}


def test_aspirer_suit_un_total_qui_change(pipeline):
    config, aspirer = pipeline["config"], pipeline["aspirer"]
    config.FICHIER_DATES.write_text(json.dumps(
        {"dates": [{"date": "2026-12-01", "sexe": "H", "nb_joueurs": 150}], "mois_sans_classement": []}))
    client = FauxClient()
    compteur = {"faites": 0, "echecs": 0, "reste": False, "a_faire": 2, "debut": 0.0}
    total = aspirer.aspirer_classement(client, "H", "2026-12-01", 150, compteur)
    assert total == 250
    assert sorted(client.appels) == [1, 2, 3]
    assert aspirer.classement_complet("H", "2026-12-01", 250)
    assert pipeline["decouvrir"].lire_dates()["dates"][0]["nb_joueurs"] == 250


def test_charger_ignore_classement_incomplet(pipeline):
    config = pipeline["config"]
    complet = ecrire_classement(config, "F", "2026-12-01", [joueur(1, "DUPONT", "Anne", 1, 30)])
    incomplet = {"date": "2026-12-01", "sexe": "H", "nb_joueurs": 250}  # 3 pages attendues, 0 présente
    config.FICHIER_DATES.write_text(json.dumps({"dates": [complet, incomplet], "mois_sans_classement": []}))
    pipeline["charger"].charger()
    pipeline["exporter"].exporter()
    con = sqlite3.connect(config.FICHIER_SQLITE)
    assert con.execute("SELECT sexe FROM dates_classement").fetchall() == [("F",)]
