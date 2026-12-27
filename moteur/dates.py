"""Le calendrier : ajouter des mois à une date."""
import calendar
from datetime import date


def ajouter_mois(d, n=1):
    m = d.month - 1 + n
    an, mois = d.year + m // 12, m % 12 + 1
    return date(an, mois, min(d.day, calendar.monthrange(an, mois)[1]))


def mois_de(d, n=0):
    """« 2026-12 », le mois de cette date décalé de n mois."""
    return ajouter_mois(d.replace(day=1), n).isoformat()[:7]
