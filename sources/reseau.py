"""Téléchargement d'adresses publiques. Au plus 5 demandes par seconde et par site, et une pause quand il le demande ou ne répond plus."""
import threading
import time
import urllib.error
import urllib.parse
import urllib.request

from sources.contrat import Absent, Erreur, HorsLigne, Limite

_rythme, _prochain, _pause, _muet = threading.Lock(), {}, {}, {}
LIMITE = "Le fournisseur de données limite les demandes. Réessaie dans quelques minutes."
MUET = "Pas de réponse du fournisseur de données. Vérifie ta connexion."


def telecharger(url):
    hote = urllib.parse.urlparse(url).netloc
    with _rythme:
        jusqua, erreur = _pause.get(hote, (0, None))
        if jusqua > time.time():
            raise erreur()
        attente = max(0, _prochain.get(hote, 0) - time.monotonic())
        _prochain[hote] = time.monotonic() + attente + (1.0 if "google" in hote else 0.2)
    time.sleep(attente)
    try:
        with urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": "mon-budget/0.3"}), timeout=12) as r:
            octets = r.read(8_000_000)
    except urllib.error.HTTPError as e:
        _muet.pop(hote, None)
        if e.code == 429:
            _pause[hote] = time.time() + 300, lambda: Limite(LIMITE)
            raise Limite(LIMITE)
        raise Absent("Donnée introuvable.") if e.code == 404 else Erreur(f"Le fournisseur de données a refusé (code {e.code}).")
    except OSError:  # réseau coupé, délai dépassé
        with _rythme:
            _muet[hote] = _muet.get(hote, 0) + 1
            if _muet[hote] >= 3:  # inutile de faire attendre chaque page 12 secondes
                _pause[hote], _muet[hote] = (time.time() + 60, lambda: HorsLigne(MUET)), 0
        raise HorsLigne(MUET)
    _muet.pop(hote, None)
    return octets
