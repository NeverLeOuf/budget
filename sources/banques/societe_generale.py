"""Société Générale : la page relit la liste de tes comptes, une fois l'écran de connexion passé.

Seuls le nom, le type et le solde sortent de la page. Format repéré grâce à Picsou Finance."""
from sources.banques.navigateur import SiteBancaire

SCRIPT = r"""(async () => {
  if (location.origin !== ORIGINE || document.readyState !== 'complete') return null;
  const visible = s => { const e = document.querySelector(s); return e && e.getClientRects().length > 0; };
  if (['#user_id', '#codeSecret', '#btn-validate', '#btn-authent', 'input[type=password]'].some(visible)) return null;
  if (Date.now() - (window.__mbLu || 0) < 8000) return window.__mbRes || window.__mbEtat || null;
  window.__mbLu = Date.now();
  const fin = (etat, change = false) => window.__mbEtat = {etat, change};
  let d;
  try {
    const r = await fetch('/icd/cbo/data/liste-prestation-v2-authsec.json?an200_typePrestations=PRESTATIONS_AVEC_MONTANT', {credentials: 'include'});
    if (!r.ok) return fin('SG a répondu ' + r.status, [404, 410].includes(r.status));
    d = await r.json();
  } catch (e) { return fin('réponse illisible (' + e.name + ')'); }
  if (String(d?.commun?.statut).toLowerCase() !== 'ok') return fin('SG n’a pas donné la liste');
  if (!Array.isArray(d?.donnees?.syntheseParGroupeProduit)) return fin('réponse sans liste', true);
  const res = [];
  for (const p of d.donnees.syntheseParGroupeProduit.flatMap(g => g.prestations || [])) {
    const code = String(p.produit || ''), nom = String(p.labelToDisplay || code).trim(), t = (code + ' ' + nom).toUpperCase();
    if (p.ferme || code === 'COMPTE_COURANT') continue;
    const type = p.assuranceVie || /TITRE|PEA|ASSURANCE|\bPER\b/.test(t) ? 'placement' : /PRET|CREDIT|EMPRUNT/.test(t) ? 'pret'
      : /LIVRET|LDD|LEP|CEL|PEL|EPARGNE/.test(t) ? 'epargne' : null;
    if (type) res.push({id: String(p.idTechnique || p.id), nom, banque: '', type, solde: p.soldes?.soldeActuel ?? null, prestation: String(p.id)});
  }
  // Dans cette liste, un prêt vaut 0 : le capital restant dû est sur la page « Prêts ».
  let detail = [];
  if (res.some(c => c.type === 'pret')) {
    try {
      const r = await fetch('/icd/espaces-thematiques/data/getLoansRecovery-authsec.json', {credentials: 'include'}), p = r.ok && await r.json();
      detail = ['creditImmo', 'creditConsoAmortissable', 'creditConsoRenouvelable'].flatMap(k => p?.donnees?.[k] || []);
    } catch {}
  }
  const prets = res.filter(c => c.type === 'pret');
  for (const c of prets) {
    const i = detail.findIndex(x => String(x.detailPret?.idPrestation) === c.prestation), x = detail[i >= 0 ? i : prets.length === 1 && detail.length === 1 ? 0 : -1];
    const d = x?.detailPret || {};
    c.solde = x?.capitalRestantDu ?? x?.montantUtilise ?? null;
    if (x) c.details = {initial: x.montantPret ?? null, taux: x.tauxClient ?? null, mensualite: x.montantProchaineEcheance ?? null, prochaine: d.dateProchaineEcheance ?? null, fin: d.dateFinPret ?? null};
  }
  for (const c of res) delete c.prestation;
  window.__mbRes = res;
  return res;
})()"""

SOCIETE_GENERALE = SiteBancaire(
    cle="sg", nom="Société Générale", origine="https://particuliers.sg.fr", depart="/icd/cbo/index-react-authsec.html",
    script=SCRIPT)
