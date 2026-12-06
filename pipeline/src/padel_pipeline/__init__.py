"""Pipeline data-padel : classement padel FFT depuis l'API publique Ten'Up.

Usage : uv run padel <étape> [options]
  decouvrir_dates   sonde les dates de classement existantes → data/dates_classement.json
  aspirer           télécharge les pages brutes → data/brut/
  charger           charge le brut dans DuckDB → data/padel.duckdb
  exporter          produit la base du site → data/export/padel.sqlite
"""

import argparse
import sys


def main() -> None:
    parser = argparse.ArgumentParser(prog="padel", description=__doc__,
                                     formatter_class=argparse.RawDescriptionHelpFormatter)
    etapes = parser.add_subparsers(dest="etape", required=True)

    p = etapes.add_parser("decouvrir_dates", help="sonder les dates de classement")
    p.add_argument("--tout", action="store_true", help="tout re-sonder depuis 2018 (ignore l'existant)")

    p = etapes.add_parser("aspirer", help="télécharger les pages brutes (reprenable)")
    p.add_argument("--sexe", choices=["H", "F"])
    p.add_argument("--date", help="AAAA-MM-JJ : une seule date")
    p.add_argument("--max-classements", type=int, help="limiter le nombre de classements traités")

    etapes.add_parser("charger", help="charger le brut dans DuckDB")
    etapes.add_parser("exporter", help="produire data/export/padel.sqlite")

    args = parser.parse_args()
    from .config import configurer_logs
    configurer_logs(args.etape)

    if args.etape == "decouvrir_dates":
        from .decouvrir import decouvrir_dates
        decouvrir_dates(tout_resonder=args.tout)
        code = 0
    elif args.etape == "aspirer":
        from .aspirer import aspirer
        code = aspirer(args.sexe, args.date, args.max_classements)
    elif args.etape == "charger":
        from .charger import charger
        code = charger()
    else:
        from .exporter import exporter
        code = exporter()
    sys.exit(code)
