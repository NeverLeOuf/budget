"""La base SQLite : connexions, migrations, et suivi de ce qui change pour ne recalculer que le nécessaire."""
from stockage.connexion import Base, ouvrir
from stockage.migrations import BaseIllisible

__all__ = ["Base", "BaseIllisible", "ouvrir"]
