"""Client de l'API publique Ten'Up des classements padel.

- 1 requête par seconde au maximum (pause imposée entre deux appels) ;
- nouvelles tentatives avec attente croissante en cas d'erreur réseau ou serveur (5xx) ;
- arrêt propre (exception `Bloque`) si l'API refuse plusieurs fois de suite (403 / 429).
"""

import logging
import time

import httpx

URL = "https://tenup.fft.fr/api/back/public/v2/classements/recherche"
USER_AGENT = "Mozilla/5.0 (X11; Linux x86_64; rv:128.0) Gecko/20100101 Firefox/128.0"

INTERVALLE_MIN_S = 1.0       # 1 requête / seconde maximum
MAX_TENTATIVES = 6           # par requête (erreurs réseau / 5xx)
ATTENTE_BASE_S = 2.0         # 2, 4, 8, 16, 32 s
MAX_BLOCAGES = 4             # 403/429 consécutifs avant abandon
ATTENTE_BLOCAGE_S = 120.0    # 2 min, 4 min, 6 min… entre deux 403/429

log = logging.getLogger("padel")


class Bloque(Exception):
    """L'API refuse nos requêtes de façon répétée : on arrête tout."""


class ErreurApi(Exception):
    """Une requête a échoué malgré les nouvelles tentatives."""


class ClientTenup:
    def __init__(self, intervalle_s: float = INTERVALLE_MIN_S) -> None:
        self._intervalle = max(intervalle_s, INTERVALLE_MIN_S)
        self._dernier_appel = 0.0
        self._blocages = 0
        self.nb_requetes = 0
        self._http = httpx.Client(
            timeout=httpx.Timeout(30.0, connect=15.0),
            headers={
                "User-Agent": USER_AGENT,
                "Accept": "application/json",
                "Content-Type": "application/json",
            },
        )

    def __enter__(self) -> "ClientTenup":
        return self

    def __exit__(self, *_exc) -> None:
        self._http.close()

    def _patienter(self) -> None:
        reste = self._intervalle - (time.monotonic() - self._dernier_appel)
        if reste > 0:
            time.sleep(reste)
        self._dernier_appel = time.monotonic()

    def recherche(self, sexe: str, date: str | None, page: int = 1,
                  referentiels: bool = False) -> dict:
        corps = {"pratique": "PADEL", "sexe": sexe, "page": page,
                 "afficheReferentiels": referentiels}
        if date:
            corps["dateClassement"] = date
        return self._post(corps)

    def _post(self, corps: dict) -> dict:
        derniere_erreur = ""
        for tentative in range(1, MAX_TENTATIVES + 1):
            self._patienter()
            self.nb_requetes += 1
            try:
                reponse = self._http.post(URL, json=corps)
            except httpx.TransportError as exc:
                derniere_erreur = f"réseau : {exc!r}"
                self._attendre_retry(tentative, derniere_erreur, corps)
                continue

            code = reponse.status_code
            if code == 200:
                self._blocages = 0
                donnees = reponse.json()
                if not isinstance(donnees, dict) or "joueurs" not in donnees:
                    raise ErreurApi(f"réponse inattendue pour {corps} : {str(donnees)[:200]}")
                return donnees
            if code in (403, 429):
                self._gerer_blocage(code, reponse, corps)
                continue
            derniere_erreur = f"HTTP {code} : {reponse.text[:200]}"
            if code >= 500 or code == 408:
                self._attendre_retry(tentative, derniere_erreur, corps)
                continue
            raise ErreurApi(f"{derniere_erreur} pour {corps}")
        raise ErreurApi(f"échec après {MAX_TENTATIVES} tentatives ({derniere_erreur}) pour {corps}")

    def _attendre_retry(self, tentative: int, erreur: str, corps: dict) -> None:
        attente = ATTENTE_BASE_S * (2 ** (tentative - 1))
        log.warning("tentative %d/%d échouée (%s) pour %s, nouvel essai dans %.0f s",
                    tentative, MAX_TENTATIVES, erreur, corps, attente)
        time.sleep(attente)

    def _gerer_blocage(self, code: int, reponse: httpx.Response, corps: dict) -> None:
        self._blocages += 1
        if self._blocages >= MAX_BLOCAGES:
            raise Bloque(f"HTTP {code} reçu {self._blocages} fois de suite : arrêt (dernier appel {corps})")
        attente = ATTENTE_BLOCAGE_S * self._blocages
        retry_after = reponse.headers.get("Retry-After", "")
        if retry_after.isdigit():
            attente = max(attente, float(retry_after))
        log.warning("HTTP %d (blocage %d/%d), pause de %.0f s", code, self._blocages,
                    MAX_BLOCAGES, attente)
        time.sleep(attente)
