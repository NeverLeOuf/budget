"""Ce que le moteur garde en mémoire pour une base, et la liste de ce qui a changé depuis."""
import threading


class Memoire:
    def __init__(self):
        self.verrou = threading.RLock()  # un seul calcul à la fois ; lire un résultat déjà prêt n'attend personne
        self.contenu = {}
        self._tout, self._touches = True, {}

    def noter(self, table, cle):
        if not self._tout:
            self._touches.setdefault(table, set()).add(cle)

    def ajouter(self, touches):
        if not self._tout:
            for table, cles in touches.items():
                self._touches.setdefault(table, set()).update(cles)

    def oublier(self):
        """Tout est à relire : un autre programme a écrit, ou un calcul s'est interrompu en route."""
        self._tout, self._touches = True, {}

    def prendre(self):
        """{table: lignes touchées} depuis la dernière fois, ou None s'il faut tout relire."""
        r = None if self._tout else self._touches
        self._tout, self._touches = False, {}
        return r
