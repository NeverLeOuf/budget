import {E, masque} from '../../noyau/etat.js';
import {eur} from '../../noyau/format.js';

// Simulateurs. Taux réglementés : service-public.gouv.fr (1er août 2026) ; prélèvements : loi de financement de la Sécurité sociale 2026.
const NOTES = {
  LEP: 'Sous condition : revenu fiscal de référence jusqu’à 23 028 € pour une part',
  'Livret Jeune': 'De 12 à 25 ans ; taux minimum, ta banque peut donner plus',
  'Livret A': 'Pour tous',
  LDDS: 'Majeurs résidant en France',
};

// Taux et plafonds viennent de plan.py : un seul endroit à tenir à jour.
export const livretsConnus = () => (E?.livrets || []).map(l => [...l, NOTES[l[0]]]);

export const PS = 0.186,
  PFU = 0.314;

// Montants masqués : les outils s'ouvrent sur des exemples, sinon leurs champs montreraient tes vrais soldes.
export const placement = type => (masque ? 0 : (E?.patrimoine?.[type] || 0) / 100);

export const moyennes = () => (masque ? null : E?.essentiel);

export const euroF = v => eur(v);
